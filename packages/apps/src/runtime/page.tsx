/**
 * A free page: an App written as HTML, CSS and a script, in any layout and look. Its markup goes into the frame's body
 * (through the lockdown's cleaner) and its script runs once it's there, with one object to work with: `opendash`. That
 * gives it what the page can't have by itself: its named queries' answers, its filters, the team's work, a figure that
 * opens the rows behind it, and the kit's pieces where it wants one. The queries, their checks, the drafts and the
 * versions are the same as any App's.
 */
import {
  type ComponentType,
  createElement,
  type JSX,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { groupsOf, isAdditive } from "../dashboard/contracts";
import { rowsOf as groupRows } from "../dashboard/groups";
import { unpressed } from "./bridge";
import {
  AppFilter,
  AppFilters,
  Chart,
  DataGrid,
  registerApp,
  Source,
  Summary,
  useOpenFigure,
  useQuery,
  useStore,
  useWork,
} from "./dashboard";
import { addedUp, type Cell } from "./data";
import { saveAndSay, sayUnanswered } from "./finish/saved";
import { chartOn } from "./kit";
import type { Shown } from "./opens";
import { type Point, pointsOf } from "./press";
import { type Format, format } from "./values";

interface FreePage {
  html: string;
  css: string;
  body: { className: string; style: string };
}

type Ask = NonNullable<Parameters<typeof useQuery>[1]>;
type NamedResult = ReturnType<typeof useQuery>;
/** The team's work as a page has it: what it saves, or couldn't, the frame says (`saveAndSay`), so `error` is only ever why it didn't load. */
type Work = Omit<ReturnType<typeof useWork>, "set" | "fresh"> & {
  set(key: string | number, change: Parameters<ReturnType<typeof useWork>["set"]>[1], name?: string): Promise<boolean>;
};
/** A row of an answer, or its place; a list of them is their total. */
type RowOf = number | object | readonly (number | object)[];
/** An answer as a page's script gets it. */
export type Answer = NamedResult & {
  /** A figure of the answer as markup: pressing it opens the rows behind it. Of several rows, their total. */
  show(row: RowOf, column: string, as?: Format): Markup;
  /** The same for anything the page draws itself: what goes into the tag of a bar, a dot, a cell. */
  opens(row: RowOf, column: string, as?: Format): Mark;
  /** The team's work on its records, when the query declares it. */
  work?: Work;
};

// ---- markup: what a page writes into itself, a value in it always text ---------------------------------------------

class Markup {
  constructor(private readonly text: string) {}
  toString() {
    return this.text;
  }
}
/** What makes an element stand for a figure; `figure` says which, for a chart's point, which has no element. */
class Mark extends Markup {
  constructor(
    text: string,
    readonly figure: string | null,
  ) {
    super(text);
  }
}
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escaped = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ENTITIES[c] as string);
const written = (v: unknown): string => {
  if (v === null || v === undefined || typeof v === "boolean") return "";
  if (Array.isArray(v)) return v.map(written).join("");
  return v instanceof Markup ? v.toString() : escaped(v);
};
const html = (parts: TemplateStringsArray, ...values: unknown[]): Markup =>
  new Markup(parts.map((part, i) => part + (i < values.length ? written(values[i]) : "")).join(""));

// ---- what the page asked for ------------------------------------------------------------------------------------------

interface Watching {
  id: number;
  query: string;
  ask: Ask;
  tell(answer: Answer): void;
  answer: Answer | null;
  /** Its answer's rows in the order they came, whatever the page does with its own list of them. */
  rows: Record<string, unknown>[];
  /** Columns of a record it asked to open: a record's own value has no rows behind it. */
  records: Set<string>;
}
interface Placed {
  id: number;
  on: Element;
  piece: ComponentType<Record<string, unknown>>;
  props: Record<string, unknown>;
}
const PIECES: Record<string, ComponentType<never>> = {
  Chart,
  DataGrid,
  Filters: AppFilters,
  Filter: AppFilter,
  Summary,
  Source,
};

let nextId = 1;
const watching = new Map<number, Watching>();
const placed = new Map<number, Placed>();
const listeners = new Set<() => void>();
let changed = () => {};
let store: ReturnType<typeof useStore> | null = null;
const open = () => {
  if (!store) throw new Error("opendash is ready once the page is drawn: use it in the page's script.");
  return store;
};

/** The charts the page drew itself: what a press on each opens, and the numbers it draws. */
const drawn = new Map<
  HTMLElement,
  { opens: ((at: Point) => Mark | null | undefined) | undefined; numbers: number[]; points(): Point[] }
>();
const numbersIn = (v: unknown, out: number[] = []): number[] => {
  if (typeof v === "number" && out.length < 400) out.push(v);
  // A point given by its place: the last is what it stands for, the ones before say where it is.
  else if (Array.isArray(v) && v.length > 1 && v.length < 4 && v.every((x) => typeof x !== "object"))
    numbersIn(v.at(-1), out);
  else if (Array.isArray(v)) for (const x of v) numbersIn(x, out);
  else if (v && typeof v === "object") {
    const { data, value } = v as { data?: unknown; value?: unknown };
    // A series' own list, however short: three bars aren't one point.
    if (Array.isArray(data)) for (const x of data) numbersIn(x, out);
    else numbersIn(data ?? value, out);
  }
  return out;
};

const opendash = {
  /**
   * A named query's answer, under the filters as they are: `tell` hears it at once (loading first) and each time it
   * changes. `ask` is what its query declares: page, pageSize, sort, where, search, record.
   */
  query(query: string, tell: (answer: Answer) => void, ask: Ask = {}) {
    if (!Object.hasOwn(open().definition.queries, query)) throw new Error(`There's no query ${query} in the manifest.`);
    if (typeof tell !== "function") throw new Error(`opendash.query("${query}", (answer) => { … }) takes a function.`);
    const id = nextId++;
    watching.set(id, { id, query, ask, tell, answer: null, rows: [], records: new Set() });
    changed();
    return {
      /** Asks again with something else: another page, a search, a record. */
      ask(next: Ask) {
        const w = watching.get(id);
        if (w) watching.set(id, { ...w, ask: { ...w.ask, ...next } });
        changed();
      },
      stop() {
        watching.delete(id);
        changed();
      },
    };
  },
  /** A filter's value and how to set it: every query it narrows answers again. */
  filter(id: string) {
    if (!Object.hasOwn(open().definition.filters, id)) throw new Error(`There's no filter ${id} in the manifest.`);
    return {
      get value() {
        return open().filters[id];
      },
      set: (value: string | string[]) => open().setFilter(id, value),
    };
  },
  /** The record shown (its key), kept in the page's address so a link opens it. */
  get record() {
    return open().record;
  },
  set record(key: string | number | null) {
    open().setRecord(key);
  },
  /** Called when a filter or the record shown changes. */
  onChange(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  html,
  format,
  /** One of the kit's pieces on an element of the page: Chart, DataGrid, Filters, Filter, Summary, Source. */
  draw(on: Element, name: string, props: Record<string, unknown> = {}) {
    const piece = Object.hasOwn(PIECES, name) ? PIECES[name] : undefined;
    if (!piece) throw new Error(`opendash.draw takes ${Object.keys(PIECES).join(", ")}, not ${name}.`);
    if (!(on instanceof Element)) throw new Error(`opendash.draw(element, "${name}") needs an element of the page.`);
    const had = [...placed.values()].find((p) => p.on === on);
    const id = had?.id ?? nextId++;
    if (!had) on.textContent = "";
    placed.set(id, { id, on, piece: piece as unknown as Placed["piece"], props });
    changed();
    return {
      remove() {
        placed.delete(id);
        changed();
      },
    };
  },
  /**
   * A chart of the page's own, from any ECharts option. Call it again on the same element to change it. `opens` says
   * which figure a pressed point is: `(p) => q.opens(p.index, "paid")`.
   */
  chart(on: HTMLElement, option: object, opens?: (at: Point) => Mark | null | undefined) {
    const chart = chartOn(on, option, opens ? (at) => pressFigure(opens(at)?.figure) : undefined);
    const numbers = numbersIn((option as { series?: unknown }).series);
    drawn.set(on, { opens, numbers, points: () => (chart.isDisposed() ? [] : pointsOf(chart)) });
    return chart;
  },
};

const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/**
 * Its rows with a yes/no column's values as true and false. The wire carries them as text, and to a script "false" is
 * true: a page once told every flat-price customer they paid by the seat. An App's own dataset says which columns are
 * yes/no; in a released one, a column that holds nothing else.
 */
function rowsOf(result: NamedResult, declared: Map<string, string> | null): Record<string, unknown>[] {
  const yesNo = result.columns
    .filter((c) => c.kind === "text")
    .map((c) => c.name)
    .filter((name) => {
      if (declared) return declared.get(name) === "boolean";
      const said = result.rows.map((r) => r[name]).filter((v) => v !== null && v !== undefined);
      return said.length > 0 && said.every((v) => v === "true" || v === "false");
    });
  if (!yesNo.length) return result.rows;
  return result.rows.map((r) => ({
    ...r,
    ...Object.fromEntries(yesNo.map((name) => [name, r[name] === null ? null : r[name] === "true"])),
  }));
}

/** One query a page watches: its answer told when it changes, and only then. */
function Watch({ w }: { w: Watching }): null {
  const result = useQuery(w.query, w.ask);
  const work = useWork(result);
  const { definition, report } = useStore();
  const opens = useOpenFigure(w.query);
  // The work as it is now, for an Undo pressed some answers later.
  const workNow = useRef(work);
  workNow.current = work;
  useEffect(() => sayUnanswered(w.query, w.id, result.failed, result.retry), [w, result.failed, result.retry]);
  useEffect(
    () => () => {
      sayUnanswered(w.query, w.id);
      for (const id of figures.keys()) if (id.startsWith(`${w.id}.`)) figures.delete(id);
    },
    [w],
  );
  const declares = Boolean(definition.queries[w.query]?.work);
  const own = definition.datasets?.[definition.queries[w.query]?.source.dataset ?? ""];
  const asked = definition.queries[w.query];
  const groups = groupsOf(asked ?? {});
  const isTime = (column: string) => result.columns.some((c) => c.name === column && c.kind === "date");
  // The same rows for the same answer: a page told again because someone took one still finds its own.
  const rows = useMemo(
    () => rowsOf(result, own ? new Map(own.columns.map((c) => [c.name, c.type])) : null),
    [result, own],
  );
  // Where each row stood in the answer, whatever order the page has since put them in.
  const places = useMemo(() => new Map<object, number>(rows.map((r, i) => [r, i])), [rows]);
  // Which answer a mark is of: one left on the page from before opens what it says, not what came after.
  const turn = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new one for each answer
  const mark = useMemo(() => `${w.id}.${turn.current++}`, [w.id, rows]);
  const key = result.key;
  const atWork = declares
    ? JSON.stringify([
        work.status,
        work.error,
        work.canWork,
        work.me,
        key ? result.rows.map((r) => [work.of(r[key] as string), work.saving(r[key] as string)]) : [],
      ])
    : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: told for a new answer or new work, never for a redraw
  useLayoutEffect(() => {
    // Asked anew of the server for an Undo; a page has the record as it was told it.
    const { fresh: _, ...told } = work;
    // The page's own array, which it may sort: a place in it is looked up by the row that's there.
    const given = rows.slice();
    const wrong = (why: string) => report("app", "error", `${w.query}: ${why}`);
    const place = (row: number | object) =>
      placeOf(typeof row === "number" ? (given[row] ?? row) : row, rows, places, groups, wrong);
    w.rows = rows;
    w.records = new Set();
    // All the groups there are: what nothing but the query's own conditions narrows.
    const complete = !result.truncated && rows.length === result.total && (!asked?.limit || rows.length < asked.limit);
    /** What a figure is of: its rows' places in the answer and what it comes to. Null when it can't be drawn from them. */
    const figureOf = (row: RowOf, column: string): { at: number[]; cells: Cell[]; every: boolean } | null => {
      // A record's own column: nothing is behind it, and the check says so.
      if (!asked?.measures && result.columns.some((c) => c.name === column && c.kind === "number"))
        w.records.add(column);
      const several = Array.isArray(row);
      const at = [...new Set(several ? row.map(place) : [place(row as number | object)])].sort((a, b) => a - b);
      const cells = at.map((i) => result.cell(i, column));
      if (!several) return { at, cells, every: false };
      // One that isn't a row of the answer has been said.
      if (at.includes(-1) && !row.includes(-1)) return null;
      const every = complete && at.length === rows.length;
      const gone = at.find((i) => !Object.hasOwn(rows, i));
      const why =
        gone !== undefined
          ? `it has ${rows.length} rows, so there's no row ${gone} to add up.`
          : !isAdditive(asked ?? {}, column)
            ? `${column} can't be added up over rows: only a count or a sum of a query of measures can.`
            : null;
      if (why) wrong(why);
      return why ? null : { at, cells, every };
    };
    const amountOf = (of: { cells: Cell[] } | null, several: boolean) =>
      !of ? null : several ? addedUp(of.cells) : of.cells[0]?.value;
    /** What pressing it opens: nothing for a row that isn't there, or for more separate groups than can be asked for. */
    const behind = (of: ReturnType<typeof figureOf>, column: string) => {
      if (!of?.at.every((i) => Object.hasOwn(rows, i))) return undefined;
      const open = opens(of.cells, undefined, of.every);
      if (!open || of.every || of.at.length < 2 || separate(of.cells)) return open;
      wrong(
        `a total of ${of.at.length} separate groups can't open its rows: ask for ${column} with a query of its own.`,
      );
      return undefined;
    };
    const separate = (cells: Cell[]) =>
      asked !== undefined &&
      groupRows(
        asked,
        cells.map((c) => c.source.open?.group ?? {}),
        isTime,
      ) !== null;
    const idOf = (of: { at: number[]; every: boolean }, column: string, as: string) =>
      `${mark}:${of.every ? "*" : of.at.join("+")}:${column}:${as}`;
    const answer: Answer = {
      ...result,
      rows: given,
      // A copy, as its rows are: what a page does to one changes no figure.
      col: (name) => Array.from(result.col(name)),
      show: (row, column, as = "number") => {
        const of = figureOf(row, column);
        const text = escaped(format(amountOf(of, Array.isArray(row)), as));
        return new Markup(
          of && behind(of, column)
            ? `<span class="od-value" data-od-value="" data-od-figure="${escaped(idOf(of, column, as))}" role="button" tabindex="0" title="Open the rows behind this number">${text}</span>`
            : `<span class="od-value" data-od-value="">${text}</span>`,
        );
      },
      opens: (row, column, as = "number") => {
        const of = figureOf(row, column);
        const figure = behind(of, column);
        if (!of || !figure) return new Mark("", null);
        const id = idOf(of, column, as);
        const words = `${figure.label}: ${format(amountOf(of, Array.isArray(row)), as)}. Open its rows`;
        return new Mark(
          `data-od-figure="${escaped(id)}" role="button" tabindex="0" aria-label="${escaped(words)}"`,
          id,
        );
      },
      ...(declares
        ? {
            work: {
              ...told,
              error: work.status === "error" ? work.error : null,
              set: (key, change, name) => saveAndSay(() => workNow.current, w.query, key, change, name),
            },
          }
        : {}),
    };
    w.answer = answer;
    figures.set(
      mark,
      (at, column, as) =>
        opens(
          (at === "*" ? [...rows.keys()] : at.split("+").map(Number)).map((i) => result.cell(i, column)),
          as,
          at === "*",
        ) ?? null,
    );
    for (const old of figures.keys())
      if (old.startsWith(`${w.id}.`) && Number(old.split(".")[1]) < turn.current - KEPT) figures.delete(old);
    try {
      unpressed(() => w.tell(answer));
    } catch (e) {
      console.error(e);
      report("app", "error", `drawing ${w.query}: ${said(e)}`);
    }
  }, [
    w.tell,
    result.status === "ok" ? result : null,
    result.status,
    result.stale,
    result.failed,
    result.error,
    result.record,
    atWork,
  ]);
  return null;
}
/** Answers of one query whose marks still open: a page rarely keeps more than the last. */
const KEPT = 8;
/**
 * What a figure of each answer opens, by its query's watcher and turn: of one row's place, of several (`3+4+7`) or of
 * them all (`*`). None for a place or a column that opens nothing.
 */
const figures = new Map<string, (at: string, column: string, as?: Format) => { label: string; go(): void } | null>();
const figureAt = (figure: string | null | undefined) => {
  const [id = "", rows = "", column = "", as] = (figure ?? "").split(":");
  return figures.get(id)?.(rows, column, as as Format | undefined) ?? null;
};
const pressFigure = (figure: string | null | undefined): boolean => {
  const at = figureAt(figure);
  at?.go();
  return at !== null;
};
const pressedFigure = (target: EventTarget | null): boolean =>
  target instanceof Element && pressFigure(target.closest<HTMLElement>("[data-od-figure]")?.dataset.odFigure);

/**
 * The place of a row in its answer. The row itself is the sure way to say it: a page that sorted or filtered the rows
 * has other numbers for them, and a wrong place opens someone else's rows. One the page made from a row (a copy with
 * its share beside it) is found by its groups.
 */
function placeOf(
  row: number | object,
  rows: object[],
  places: Map<object, number>,
  groups: string[],
  wrong: (why: string) => void,
): number {
  if (typeof row === "number") return row;
  const at = places.get(row);
  if (at !== undefined) return at;
  const of = row as Record<string, unknown>;
  const found = groups.length
    ? rows.findIndex((r) => groups.every((g) => g in of && (r as Record<string, unknown>)[g] === of[g]))
    : -1;
  if (found < 0) wrong("show and opens take one of its own rows, or a copy that keeps its groups.");
  return found;
}

/** A page's script written for a whole document waits for it to be ready: here it is, by the time the script runs. */
function readyAlready() {
  for (const on of [document, window]) {
    const add = on.addEventListener.bind(on) as typeof on.addEventListener;
    on.addEventListener = ((
      type: string,
      fn: EventListenerOrEventListenerObject,
      options?: AddEventListenerOptions,
    ) => {
      if (type !== "DOMContentLoaded" && type !== "load") return add(type, fn, options);
      const event = new Event(type);
      queueMicrotask(() => (typeof fn === "function" ? fn.call(on, event) : fn?.handleEvent(event)));
    }) as typeof on.addEventListener;
  }
}

function Page({ page, run }: { page: FreePage; run: () => void }): JSX.Element {
  const now = useStore();
  store = now;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const at = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page is written once, then it's its own script's
  useLayoutEffect(() => {
    const box = at.current as HTMLDivElement;
    // Its own body: the frame's, with nothing of ours between it and what it holds.
    const root = document.getElementById("root") as HTMLElement;
    root.style.display = "contents";
    document.body.className = page.body.className;
    document.body.setAttribute("style", page.body.style);
    changed = redraw;
    box.innerHTML = page.html;
    try {
      run();
    } catch (e) {
      console.error(e);
      now.report("app", "error", `its script stopped: ${said(e)}`);
      const note = document.createElement("p");
      note.className = "od-error";
      note.textContent = `This App's script stopped: ${said(e)}`;
      box.prepend(note);
    }
    return () => {
      changed = () => {};
      watching.clear();
      placed.clear();
      drawn.clear();
      listeners.clear();
      root.style.display = "";
      document.body.removeAttribute("class");
      document.body.removeAttribute("style");
    };
  }, []);
  useEffect(() => {
    const press = (e: MouseEvent) => {
      if (pressedFigure(e.target)) e.stopPropagation();
    };
    const key = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && pressedFigure(e.target)) e.preventDefault();
    };
    window.addEventListener("click", press, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("click", press, true);
      window.removeEventListener("keydown", key, true);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: heard when these change
  useEffect(() => {
    for (const fn of listeners) fn();
  }, [now.filters, now.record]);
  // A piece whose element the page has since replaced goes with it.
  const there = [...placed.values()].filter((p) => p.on.isConnected);
  return (
    <>
      <div ref={at} style={{ display: "contents" }} />
      {[...watching.values()].map((w) => (
        <Watch key={w.id} w={w} />
      ))}
      {there.map((p) => createPortal(createElement(p.piece, p.props), p.on, String(p.id)))}
    </>
  );
}

/** What of this page opens rows, and what doesn't: for the render check. None when the App isn't a page. */
export function shownNow(): Shown | null {
  if (!store) return null;
  const queries = store.definition.queries;
  const answers = [...watching.values()].flatMap((w) => {
    const q = queries[w.query];
    const measures = Object.keys(q?.measures ?? {});
    return q && measures.length && w.answer?.status === "ok"
      ? [
          {
            query: w.query,
            rows: w.rows,
            measures,
            adds: measures.filter((m) => isAdditive(q, m)),
            by: groupsOf(q),
          },
        ]
      : [];
  });
  const records = new Map<string, Set<string>>();
  for (const w of watching.values())
    for (const column of w.records) records.set(w.query, (records.get(w.query) ?? new Set()).add(column));
  const opened = new Set<string>();
  const opening = (figure: string | null | undefined): boolean => {
    if (!figureAt(figure)) return false;
    const [id, row, measure] = (figure ?? "").split(":");
    const w = watching.get(Number.parseInt(id ?? "", 10));
    opened.add(`${w?.query}:${row === "*" ? [...(w?.rows.keys() ?? [])].join("+") : row}:${measure}`);
    return true;
  };
  const dead: Element[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("[data-od-figure]"))
    if (!opening(el.dataset.odFigure)) dead.push(el);
  // The ready-made pieces that open every figure they draw.
  for (const p of placed.values())
    if ((p.piece === PIECES.Chart || p.piece === PIECES.DataGrid) && typeof p.props.query === "string")
      opened.add(`${p.props.query}:*`);
  const charts: Shown["charts"] = [];
  for (const [on, c] of drawn) {
    if (!on.isConnected) {
      drawn.delete(on);
      continue;
    }
    // Asked of each of its points, as a press would.
    const opens = c.points().filter((at) => {
      try {
        return opening(c.opens?.(at)?.figure);
      } catch {
        return false;
      }
    });
    if (!opens.length) charts.push({ on, numbers: c.numbers });
  }
  return { answers, records, opened, charts, dead };
}

/** A free page's bundle calls this as it loads: its markup and styles, and what runs its scripts. */
export function registerPage(page: FreePage, run: () => void) {
  readyAlready();
  Object.defineProperty(window, "opendash", { value: Object.freeze(opendash), configurable: false, writable: false });
  registerApp(() => <Page page={page} run={run} />, page.css);
}
