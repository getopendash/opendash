// A pressed number in words: what it's called, how it's counted, what narrows it, and how the rows behind it make it up.
// Worked out from the definition, so the App, the list beside it and a question about it all say the same.
import { grainOf } from "./contracts";
import type { Definition, NamedQuery } from "./definition";
import type { PeriodPreset } from "./periods";
import { dateLabel, groupLabel, human, named, PERIOD_LABELS } from "./words";

export { human };

type Group = Record<string, string | number | null>;

/** A pressed number: its query, which of its measures, its group, and the filters it was asked with. */
export interface Figure {
  drill: string;
  filters: Record<string, string | string[]>;
  group: Group;
  measure?: string;
  /** The number, and as the App wrote it: "$424,581". */
  value?: number | string | null;
  shown?: string;
}

/** What a measure takes from each row: its operation and column; null for a count of rows or a named measure. */
export function measuredOf(q: NamedQuery, measure: string | undefined): { op: string; column: string } | null {
  const m = measure !== undefined && q.measures && Object.hasOwn(q.measures, measure) ? q.measures[measure] : undefined;
  if (!m || m[0] === "count" || m[0] === "measure" || m[0] === "metric" || m[1] === undefined) return null;
  return { op: m[0], column: m[1] };
}

/** A group's value in words: a month as "Sep 2026", never as its first second. */
export function groupWords(q: NamedQuery, output: string, value: string | number | null): string {
  const grain = grainOf(q, output);
  return grain && value !== null ? dateLabel(String(value), grain).full : groupLabel(value);
}

/** What a number is called: "Paid, Sep 2026, Growth". A group that's only a number says of what: "Payments, hour 12". */
export const figureLabel = (q: NamedQuery, group: Group, measure: string | undefined): string =>
  [
    ...(measure ? [human(measure)] : []),
    ...Object.entries(group).map(([k, v]) => {
      const words = groupWords(q, k, v);
      const number = typeof v === "number" || !/\p{L}/u.test(words);
      return number && !grainOf(q, k) ? `${named(k)} ${words}` : words;
    }),
  ].join(", ");

const DAY = /^\d{4}-\d{2}-\d{2}(T|$)/;
const said = (v: unknown): string =>
  Array.isArray(v)
    ? v.map(said).join(" or ")
    : typeof v === "string" && DAY.test(v)
      ? dateLabel(v, "day").full
      : String(v);
const CONDITIONS: Record<string, (v: string) => string> = {
  "=": (v) => `is ${v}`,
  "!=": (v) => `isn't ${v}`,
  in: (v) => `is ${v}`,
  "not in": (v) => `isn't ${v}`,
  contains: (v) => `contains ${v}`,
  ">": (v) => `is over ${v}`,
  ">=": (v) => `is ${v} or more`,
  "<": (v) => `is under ${v}`,
  "<=": (v) => `is ${v} or less`,
  "is null": () => "is empty",
  "is not null": () => "isn't empty",
};

/** The conditions a query's own list adds to the rows behind its numbers. */
const drillsWhere = (d: Definition, q: NamedQuery) =>
  (q.drill && Object.hasOwn(d.queries, q.drill) ? d.queries[q.drill]?.where : undefined) ?? [];

/** How a number is counted, and everything that narrows the rows listed. `listed`: whether they show what it adds up. */
export function aboutFigure(d: Definition, f: Figure, listed = true): { counted: string | null; narrowed: string[] } {
  const q = Object.hasOwn(d.queries, f.drill) ? d.queries[f.drill] : undefined;
  if (!q) return { counted: null, narrowed: [] };
  const def = f.measure !== undefined ? q.measures?.[f.measure] : undefined;
  const of = measuredOf(q, f.measure);
  const name = of ? human(of.column) : "";
  const counted = !def
    ? null
    : of
      ? ((
          {
            sum: `${name}, added up.${listed ? " Rows where it's 0 or empty are left out." : ""}`,
            avg: `The average ${named(of.column)} of the rows that have one.`,
            min: `The lowest ${named(of.column)} there is.`,
            max: `The highest ${named(of.column)} there is.`,
            count_distinct: `How many different values of ${named(of.column)} there are: one may be in several rows.`,
          } as Record<string, string>
        )[of.op] ?? null)
      : def[0] === "count"
        ? "The rows, counted."
        : `${human(def[1] ?? f.measure ?? "")} as your workspace defines it, worked out from these rows.`;
  const narrowed = Object.entries(f.group).map(([k, v]) => {
    const column = grainOf(q, k) ? k.slice(0, k.lastIndexOf("_")) : k;
    return `${human(column)}: ${groupWords(q, k, v)}`;
  });
  for (const [id, value] of Object.entries(f.filters)) {
    const filter = Object.hasOwn(d.filters, id) ? d.filters[id] : undefined;
    const values = (Array.isArray(value) ? value : [value]).filter((v) => v !== "" && v !== undefined);
    if (!filter || !values.length) continue;
    const words = values.map((v) => (filter.kind === "period" ? (PERIOD_LABELS[v as PeriodPreset] ?? v) : v));
    narrowed.push(`${filter.label}: ${words.join(" or ")}`);
  }
  for (const [column, op, value] of [...(q.where ?? []), ...drillsWhere(d, q)])
    narrowed.push(`${human(column)} ${CONDITIONS[op]?.(said(value)) ?? op}`);
  return { counted, narrowed };
}

const written = (v: number | string) =>
  Number.isFinite(Number(v)) ? Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }) : said(v);
/** The same number, but for what adding up decimals in another order does to it; or the same day. */
const same = (a: number | string, b: number | string) =>
  Number.isFinite(Number(a)) && Number.isFinite(Number(b))
    ? Math.abs(Number(a) - Number(b)) <= 0.005 + Math.abs(Number(a)) * 1e-9
    : said(a) === said(b);

/**
 * What the rows listed make, said from what the source answered for these very rows and never taken for granted: with
 * their own total beside the number that was pressed, or why the two differ.
 */
export function rowsMake(
  d: Definition,
  f: Figure,
  /** `figure`: the measure over the rows listed, as the source answered; absent when it isn't known. */
  got: { rows: number; figure?: number | string | null; search?: string },
): string {
  const q = Object.hasOwn(d.queries, f.drill) ? d.queries[f.drill] : undefined;
  const def = f.measure !== undefined ? q?.measures?.[f.measure] : undefined;
  const of = q ? measuredOf(q, f.measure) : null;
  const rows = `${got.rows.toLocaleString("en-US")} ${got.rows === 1 ? "row" : "rows"}`;
  const head = got.search ? `${rows} with “${got.search}”` : rows;
  const pressed = f.value === undefined || f.value === "" ? null : f.value;
  const shown = f.shown ?? (pressed === null ? "" : written(pressed));
  if (!def || !q) return `${head}.`;
  const differs = drillsWhere(d, q).length
    ? `The App says ${shown}: this list leaves some of its rows out`
    : `The App says ${shown}, from an earlier reading`;
  if (def[0] === "count") {
    if (got.search || pressed === null || Number(pressed) === got.rows) return `${head}, each counted once.`;
    return `${head}. ${differs}.`;
  }
  if (!of) return `${head}. ${human(def[1] ?? f.measure ?? "")} is worked out from all of them.`;
  const name = human(of.column);
  if (got.figure === undefined) return `${head}. ${name} isn't shown row by row in this App.`;
  if (got.figure === null) return `${head}.`;
  const made = !got.search && pressed !== null && same(got.figure, pressed) ? shown : written(got.figure);
  const words = (
    {
      sum: `${name} adds up to ${made}`,
      avg: `Their average ${named(of.column)} is ${made}`,
      min: `Their lowest ${named(of.column)} is ${made}`,
      max: `Their highest ${named(of.column)} is ${made}`,
      count_distinct: `They hold ${made} different values of ${named(of.column)}`,
    } as Record<string, string>
  )[of.op];
  const moved = !got.search && pressed !== null && !same(got.figure, pressed);
  return `${head}. ${words}${moved ? `. ${differs}` : ""}.`;
}
