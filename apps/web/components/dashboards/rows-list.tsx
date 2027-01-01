"use client";

import { Button, SearchField, toast } from "@heroui/react";
import { aboutFigure, human, measuredOf, rowsMake } from "@opendash/apps/dashboard/figure";
import type { ColumnKind, DrawDashboard, OpenRows, WireResult } from "@opendash/apps/protocol";
import { csvCell } from "@opendash/core/csv";
import { DataTable, dataColumns, useDataTable } from "@opendash/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { type Answered, askRows, ROWS_PAGE, type RowsAnswer, type RowsAsk } from "@/lib/number-rows";

type Definition = Parameters<typeof aboutFigure>[0];
type Row = { id: string; cells: Record<string, number | string | null> };

const time = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
/** The most rows a CSV holds. */
const CSV_ROWS = 5_000;
/** How long after the last letter a search is asked. */
const TYPING_MS = 250;

/** A column's decimals: as many as its rows need, two at most, and the same in each so they line up. */
const decimalsOf = (values: unknown[]) =>
  Math.max(0, ...values.map((v) => Math.min(2, String(v ?? "").split(".")[1]?.length ?? 0)));

/** A cell as the App shows it: dates as UTC days, amounts grouped, a key as it is. */
function cellText(v: number | string | null | undefined, kind: ColumnKind, key: boolean, decimals: number): string {
  if (v === null || v === undefined || v === "") return "—";
  if (kind === "date") {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? String(v) : day.format(d);
  }
  return kind === "number" && !key
    ? Number(v).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : String(v);
}

/** Saves the rows as they're listed (their order, what was searched), a page at a time. */
async function saveCsv(name: string, read: (page: number) => Promise<RowsAnswer | null>): Promise<number> {
  const first = await read(0);
  if (!first) return 0;
  const { columns, total } = first.result;
  const pages: WireResult[] = [first.result];
  for (let p = 1; p * ROWS_PAGE < Math.min(total, CSV_ROWS); p++) {
    const got = await read(p);
    if (got) pages.push(got.result);
  }
  const head = columns.map((c) => csvCell(human(c.name))).join(",");
  const lines = pages.flatMap((pg) =>
    Array.from({ length: pg.rowCount }, (_, i) =>
      pg.columns.map((c) => csvCell(c.values[i] as number | string | null)).join(","),
    ),
  );
  const blob = new Blob([`${head}\n${lines.slice(0, CSV_ROWS).join("\n")}\n`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${
    name
      .replace(/[^\p{L}\p{N} ,._-]+/gu, " ")
      .trim()
      .slice(0, 80) || "rows"
  }.csv`;
  link.click();
  URL.revokeObjectURL(url);
  return total;
}

/**
 * The rows behind a number: what it is and how it's counted, its rows with what makes it up first, and what they come
 * to. They're sorted, searched and totalled by the source over all of them, never over the page on screen. The last
 * rows stay while the next ones load.
 */
export function RowsList({
  dashboardId,
  definition,
  draw,
  open,
  onAsk,
}: {
  dashboardId: string;
  definition: Definition;
  draw: { revision: string; reads?: DrawDashboard["reads"] };
  open: OpenRows;
  /** Asks about them in the Ask panel: the number explained, or a question of one's own about `rows` of them. */
  onAsk: (about: "explain" | { rows: number; search: string }) => void;
}) {
  const [typed, setTyped] = useState("");
  const [ask, setAsk] = useState<RowsAsk>({ page: 0 });
  const [shown, setShown] = useState<{ answer: RowsAnswer; ask: RowsAsk } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tries, setTries] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const { revision } = draw;

  useEffect(() => {
    const later = setTimeout(
      () => setAsk((a) => ((a.search ?? "") === typed.trim() ? a : { ...a, page: 0, search: typed.trim() })),
      TYPING_MS,
    );
    return () => clearTimeout(later);
  }, [typed]);

  const send = useMemo(
    () => (requests: unknown[]) =>
      api.dashboards.query({ dashboardId, revision, requests: requests as never }) as Promise<Answered[]>,
    [dashboardId, revision],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks the same again
  useEffect(() => {
    let over = false;
    setLoading(true);
    setError(null);
    askRows(send, open, ask, () => over)
      .then((answer) => {
        if (!answer || over) return;
        // A page past the last (fewer rows now): back to the first.
        if (answer.result.pastEnd && ask.page > 0) return setAsk({ ...ask, page: 0 });
        setShown({ answer, ask });
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (over) return;
        setError(e instanceof Error ? e.message : "It failed.");
        setLoading(false);
      });
    return () => {
      over = true;
    };
  }, [send, open, ask, tries]);

  // Another page is read from its first row.
  const scroller = useRef<HTMLDivElement>(null);
  const page = shown?.ask.page ?? 0;
  const seen = useRef(0);
  useEffect(() => {
    if (seen.current !== page) scroller.current?.scrollTo({ top: 0 });
    seen.current = page;
  }, [page]);

  const r = shown?.answer.result;
  const q = definition.queries[open.drill];
  const measured = q ? measuredOf(q, open.measure)?.column : undefined;
  const shape = r
    ? JSON.stringify([r.columns.map((c) => [c.name, c.kind, c.kind === "number" ? decimalsOf(c.values) : 0]), r.key])
    : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: new columns only when they are other columns
  const columns = useMemo(() => {
    const col = dataColumns<Row>();
    return (r?.columns ?? []).map((c, i) => {
      const number = c.kind === "number" && c.name !== r?.key;
      const decimals = number ? decimalsOf(c.values) : 0;
      return col.accessor((row): unknown => row.cells[c.name] ?? null, {
        id: c.name,
        header: human(c.name),
        cell: (x) => cellText(x.row.original.cells[c.name], c.kind, c.name === r?.key, decimals),
        sortDescFirst: c.kind !== "text",
        meta: {
          ...(number ? { align: "end" as const } : {}),
          className: `ui-record-text ${number ? "tabular-nums" : ""} ${c.name === measured ? "font-medium text-foreground" : ""}`,
          rowHeader: i === 0,
        },
      });
    });
  }, [shape, measured]);
  const data = useMemo<Row[]>(
    () =>
      r
        ? Array.from({ length: r.rowCount }, (_, i) => ({
            id: String(i),
            cells: Object.fromEntries(r.columns.map((c) => [c.name, c.values[i] ?? null])),
          }))
        : [],
    [r],
  );
  // As the server sorts it when nobody chose: what makes up most of the number first.
  const biggest = measured && r?.columns.some((c) => c.name === measured) && q ? measuredOf(q, open.measure)?.op : null;
  const sort =
    ask.sort ?? (biggest && biggest !== "count_distinct" ? `${biggest === "min" ? "" : "-"}${measured}` : "");
  const table = useDataTable<Row>({
    columns,
    data,
    getRowId: (row) => row.id,
    manualSorting: true,
    state: { sorting: sort ? [{ id: sort.replace(/^-/, ""), desc: sort.startsWith("-") }] : [] },
    onSortingChange: (next) => {
      const [to] = typeof next === "function" ? next(table.state.sorting) : next;
      if (to) setAsk((a) => ({ ...a, page: 0, sort: `${to.desc ? "-" : ""}${to.id}` }));
    },
  });

  const about = aboutFigure(definition, open, !r || r.columns.some((c) => c.name === measured));
  const read = draw.reads?.[open.drill];
  const search = shown?.ask.search ?? "";
  const from = r?.service
    ? `From ${r.service.name}${r.service.scope === "personal" ? ", read as you" : ""}, ${time.format(new Date(r.service.fetchedAt))}`
    : r
      ? `From ${read ? `${read.source} · ${read.dataset}` : human(r.dataset.replace(/^t_/, ""))}, read ${time.format(new Date(r.asOf))}`
      : "";
  const first = page * ROWS_PAGE;
  return (
    <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-3 pb-6">
      <div className="flex flex-col gap-1">
        {open.shown ? <p className="font-semibold text-title tabular-nums">{open.shown}</p> : null}
        {r ? (
          <p className="text-body" aria-live="polite">
            {rowsMake(definition, open, {
              rows: r.total,
              ...(shown?.answer.figure === undefined ? {} : { figure: shown.answer.figure }),
              ...(search ? { search } : {}),
            })}
          </p>
        ) : null}
        <p className="text-small text-muted">{[about.counted, from ? `${from}.` : null].filter(Boolean).join(" ")}</p>
        {about.narrowed.length ? (
          <p className="text-small text-muted">Only where: {about.narrowed.join(" · ")}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {r?.total ? (
          <>
            <Button size="sm" variant="outline" onPress={() => onAsk("explain")}>
              Explain this number
            </Button>
            <Button size="sm" variant="outline" onPress={() => onAsk({ rows: r.total, search })}>
              Ask about {r.total === 1 ? "this row" : `these ${r.total.toLocaleString("en-US")}`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              isPending={downloading}
              onPress={() => {
                setDownloading(true);
                saveCsv(open.label, (page) => askRows(send, { ...open }, { ...(shown?.ask ?? ask), page }))
                  .then((total) => {
                    if (total > CSV_ROWS) toast(`The first ${CSV_ROWS.toLocaleString("en-US")} rows were saved.`);
                  })
                  .catch((e: unknown) => toast.danger(e instanceof Error ? e.message : "It couldn't be saved."))
                  .finally(() => setDownloading(false));
              }}
            >
              Download CSV
            </Button>
          </>
        ) : null}
      </div>
      {shown?.answer.searchable || typed ? (
        <SearchField
          aria-label="Search these rows"
          value={typed}
          onChange={setTyped}
          className="w-full max-w-md shrink-0"
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Search these rows…" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      ) : null}
      {error ? (
        <p className="flex flex-wrap items-center gap-2 text-body text-danger" role="alert">
          {error}
          <Button size="sm" variant="outline" onPress={() => setTries((n) => n + 1)}>
            Try again
          </Button>
        </p>
      ) : null}
      {!r && loading ? <p className="text-body text-muted">Reading the rows…</p> : null}
      {r ? (
        <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={loading}>
          <DataTable
            table={table}
            label={`The rows behind ${open.label}`}
            variant="plain"
            empty={<p className="px-4 py-6 text-body text-muted">{search ? `No row has “${search}”.` : "No rows."}</p>}
          />
          <div className="flex items-center justify-between pt-2 text-small text-muted">
            <span className="tabular-nums">
              {r.total
                ? `${(first + 1).toLocaleString("en-US")}–${(first + r.rowCount).toLocaleString("en-US")} of ${r.total.toLocaleString("en-US")}`
                : ""}
            </span>
            {r.total > ROWS_PAGE ? (
              <span className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={ask.page === 0}
                  onPress={() => setAsk((a) => ({ ...a, page: a.page - 1 }))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={(ask.page + 1) * ROWS_PAGE >= r.total}
                  onPress={() => setAsk((a) => ({ ...a, page: a.page + 1 }))}
                >
                  Next
                </Button>
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
