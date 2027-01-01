/**
 * The figures on a page that nothing opens: a total in a sentence, a bar with its amount in its hint, a chart drawn
 * from a query's numbers. Found by the figure itself: what the page says, or draws, is one a query of measures gave,
 * and no mark on the page opens that row of it; or the total of a query's rows, all of them or the ones that share a
 * value. Any other figure the page worked out is no query's, and isn't said.
 */

import { total } from "./data";
import type { ProbeFinding } from "./probe";
import { type Format, format } from "./values";

/** A query of measures as a page has it: its rows and its measures. */
export interface Measured {
  query: string;
  rows: Record<string, unknown>[];
  measures: string[];
  /** The measures that add up over rows, and the columns the query groups by. */
  adds: string[];
  by: string[];
}
export interface Shown {
  answers: Measured[];
  /** Columns of records the page asked to open, by their query. */
  records: Map<string, Set<string>>;
  /** `query:row:measure` (`3+5+8` for the total of several rows) for each figure something opens, and `query:*` where a piece opens them all. */
  opened: Set<string>;
  /** Charts of the page's own that open nothing, by the numbers they draw. */
  charts: { on: Element; numbers: number[] }[];
  /** Marks that would open nothing when pressed. */
  dead: Element[];
}

const WRITTEN: Format[] = ["number", "money", "money-compact", "percent"];
/** A figure in running text: "$424,581", "$757.3K", "1,015", "83.4%"; never the digits of a name ("#412", "INV-0031"). */
const FIGURES = /(?<![\w#./:-])[-−]?[$€£]?\d[\d,]*(?:\.\d+)?\s?(?:%|[KMB]\b)?(?![\w-])/g;
const digits = (s: string) => s.replace(/\D/g, "").length;
/** One that could hardly be there by chance. "412" or "8.3%" could: enough of them together couldn't. */
const telling = (s: string) => digits(s) > 3 || /[$€£KMB]/.test(s);
/** A total says more than one row's figure by chance: a round "$1,200" may as well be a goal. */
const exact = (s: string) => telling(s) && s.replace(/\D/g, "").replace(/^0+|0+$/g, "").length > 2;
const ENOUGH = 4;
const inSight = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};
/** Each query's figures looked for, at most. */
const ROWS = 400;

export function unopened(root: Element, { answers, records, opened, charts, dead }: Shown): ProbeFinding[] {
  const out: ProbeFinding[] = [];
  /**
   * `row`: its place, or the places of the rows it adds up. `rows`: how many like it there are. `totals`: for a total,
   * what its rows share: a column, or nothing ("") for all of them.
   */
  type Of = { query: string; row: string; measure: string; rows: number; totals: string | null };
  const known = new Map<string, Of[]>();
  const raw = new Map<number, Of[]>();
  const shut = (x: Of) => !opened.has(`${x.query}:*`) && !opened.has(`${x.query}:${x.row}:${x.measure}`);
  const keep = <K>(to: Map<K, Of[]>, at: K, of: Of) => {
    const had = to.get(at);
    if (had) had.push(of);
    else to.set(at, [of]);
  };
  const know = (n: number, of: Of) => {
    if (!Number.isFinite(n) || !n) return;
    keep(raw, n, of);
    for (const f of WRITTEN) {
      const text = format(n, f);
      if (digits(text) >= 3) keep(known, text, of);
    }
  };
  for (const a of answers) {
    const rows = a.rows.slice(0, ROWS);
    const figure = { query: a.query, rows: a.rows.length };
    for (const [row, r] of rows.entries())
      for (const measure of a.measures)
        know(Number(r[measure] ?? Number.NaN), { ...figure, row: String(row), measure, totals: null });
    if (a.rows.length > ROWS) continue;
    // What a page adds up: all the rows, and the ones that share a value of a column.
    for (const column of ["", ...a.by]) {
      const shared = new Map<unknown, number[]>();
      for (const [row, r] of rows.entries()) {
        const value = column ? r[column] : "";
        shared.set(value, [...(shared.get(value) ?? []), row]);
      }
      for (const at of shared.values())
        for (const measure of at.length > 1 ? a.adds : [])
          know(total(at.map((row) => Number(rows[row]?.[measure] ?? 0))), {
            query: a.query,
            rows: shared.size,
            row: at.join("+"),
            measure,
            totals: column,
          });
    }
  }
  const found = new Map<string, Of & { said: string; at: Set<string>; sure: boolean; drawn: boolean }>();
  const look = (text: string, drawn: boolean) => {
    for (const [hit] of text.matchAll(FIGURES)) {
      const said = hit.trim();
      const of = known.get(said);
      // One another query's mark opens is opened, whichever of them gave it.
      const [x] = of?.every(shut) ? of : [];
      if (!x) continue;
      const which = `${x.query}:${x.measure}:${x.totals !== null}`;
      const had = found.get(which) ?? { ...x, said, at: new Set<string>(), sure: false, drawn };
      had.at.add(x.row);
      if ((x.totals === null ? telling(said) : exact(said)) && !had.sure) Object.assign(had, { sure: true, said });
      found.set(which, had);
    }
  };
  const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = words.nextNode(), i = 0; n && i < 4_000; n = words.nextNode(), i += 1) {
    const at = n.parentElement;
    if (at && /\d/.test((n as Text).data) && !at.closest('[data-od-figure], [class^="od-"], option') && inSight(at))
      look((n as Text).data, false);
  }
  for (const el of root.querySelectorAll("[data-hint]:not([data-od-figure])"))
    if (!el.closest('[data-od-figure], [class^="od-"]') && inSight(el)) look(el.getAttribute("data-hint") ?? "", true);
  const told = new Set<string>();
  for (const { query, measure, rows, said, at, sure, drawn, totals } of found.values()) {
    const added = totals !== null;
    if (told.has(`${query}:${added}`) || (!sure && (added || at.size < Math.min(ENOUGH, rows)))) continue;
    told.add(`${query}:${added}`);
    const row = added ? "rows" : "row";
    const mark = `put \${q.opens(${row}, "${measure}")} in the tag of`;
    const how = drawn
      ? `${mark} the mark that stands for it`
      : `draw it with q.show(${row}, "${measure}"), or ${mark} what stands for it`;
    const more =
      at.size > 1 ||
      [...found.values()].some((x) => x.query === query && (x.totals !== null) === added && x.measure !== measure);
    const what = added ? `a total of ${query}'s rows, with \`rows\` the ones it adds up` : query;
    out.push({
      kind: "use",
      message: `“${said}”${more ? ` and other figures of ${query} open` : " opens"} nothing when pressed (${what}): ${how}.`,
    });
  }
  for (const [query, columns] of records)
    out.push({
      kind: "use",
      message: `${query} lists records, so its ${[...columns].join(" and ")} open${columns.size > 1 ? "" : "s"} nothing when pressed. Where it was added up from other rows (what a customer paid, from their invoices), take it from a query of measures by that record (\`by\` its key and its name, sorted, with a limit), and show opens those rows. Where it's the record's own (an invoice's amount), write it with opendash.format.`,
    });
  for (const { on, numbers } of charts) {
    // The query and measure most of its numbers are: a few alike by chance aren't its figures.
    const hits = new Map<string, { of: Of; values: Set<number> }>();
    for (const n of numbers)
      for (const of of raw.get(n) ?? []) {
        const which = `${of.query}:${of.measure}:${of.totals}`;
        const had = hits.get(which) ?? { of, values: new Set<number>() };
        had.values.add(n);
        hits.set(which, had);
      }
    // Its rows' own figures before their totals, when as many are either.
    const [best] = [...hits.values()].sort(
      (a, b) => b.values.size - a.values.size || Number(a.of.totals !== null) - Number(b.of.totals !== null),
    );
    const first = best?.of;
    if (!best || !first || !shut(first) || !inSight(on)) continue;
    if (best.values.size < Math.max(2, Math.min(ENOUGH, first.rows))) continue;
    // Small counts add up to one another by chance: a chart of totals draws little else.
    if (first.totals !== null && best.values.size * 2 <= new Set(numbers.filter((n) => n !== 0)).size) continue;
    const point =
      first.totals === null
        ? `(p) => q.opens(p.index, "${first.measure}")`
        : `(p) => q.opens(q.rows.filter((r) => …), "${first.measure}"), the rows each point adds up`;
    out.push({
      kind: "use",
      message: `The chart on ${on.id ? `#${on.id}` : `<${on.localName}>`} draws ${first.totals === null ? "" : "totals of "}${first.query}'s figures and its points open nothing: give opendash.chart a third argument, ${point}.`,
    });
  }
  if (dead.length)
    out.push({
      kind: "use",
      message: `${dead.length === 1 ? "A mark is" : `${dead.length} marks are`} there to open rows and would open none: only q.show and q.opens make one, each time the answer changes.`,
    });
  return out;
}
