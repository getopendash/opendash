/**
 * The figures on a page that nothing opens: a total in a sentence, a bar with its amount in its hint, a chart drawn
 * from a query's numbers. Found by the figure itself: what the page says, or draws, is one a query of measures gave,
 * and no mark on the page opens that row of it. A figure the page worked out is no query's, and isn't said.
 */
import type { ProbeFinding } from "./probe";
import { type Format, format } from "./values";

/** A query of measures as a page has it: its rows and its measures. */
export interface Measured {
  query: string;
  rows: Record<string, unknown>[];
  measures: string[];
}
export interface Shown {
  answers: Measured[];
  /** `query:row:measure` for each figure something opens, and `query:*` where a piece opens them all. */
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
const ENOUGH = 4;
const inSight = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};
/** Each query's figures looked for, at most. */
const ROWS = 400;

export function unopened(root: Element, { answers, opened, charts, dead }: Shown): ProbeFinding[] {
  const out: ProbeFinding[] = [];
  type Of = { query: string; row: number; measure: string; rows: number };
  const known = new Map<string, Of[]>();
  const raw = new Map<number, Of[]>();
  const shut = (x: Of) => !opened.has(`${x.query}:*`) && !opened.has(`${x.query}:${x.row}:${x.measure}`);
  const keep = <K>(to: Map<K, Of[]>, at: K, of: Of) => {
    const had = to.get(at);
    if (had) had.push(of);
    else to.set(at, [of]);
  };
  for (const a of answers)
    for (const [row, r] of a.rows.slice(0, ROWS).entries())
      for (const measure of a.measures) {
        const n = typeof r[measure] === "number" ? (r[measure] as number) : Number(r[measure] ?? Number.NaN);
        if (!Number.isFinite(n) || !n) continue;
        const of = { query: a.query, row, measure, rows: a.rows.length };
        keep(raw, n, of);
        for (const f of WRITTEN) {
          const text = format(n, f);
          if (digits(text) >= 3) keep(known, text, of);
        }
      }
  const found = new Map<string, Of & { said: string; at: Set<number>; sure: boolean; drawn: boolean }>();
  const look = (text: string, drawn: boolean) => {
    for (const [hit] of text.matchAll(FIGURES)) {
      const said = hit.trim();
      const of = known.get(said);
      // One another query's mark opens is opened, whichever of them gave it.
      const [x] = of?.every(shut) ? of : [];
      if (!x) continue;
      const which = `${x.query}:${x.measure}`;
      const had = found.get(which) ?? { ...x, said, at: new Set<number>(), sure: false, drawn };
      had.at.add(x.row);
      if (telling(said) && !had.sure) Object.assign(had, { sure: true, said });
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
  for (const { query, measure, rows, said, at, sure, drawn } of found.values()) {
    if (told.has(query) || (!sure && at.size < Math.min(ENOUGH, rows))) continue;
    told.add(query);
    const how = drawn
      ? `put \${q.opens(row, "${measure}")} in the tag of the mark that stands for it`
      : `draw it with q.show(row, "${measure}"), or put \${q.opens(row, "${measure}")} in the tag of what stands for it`;
    const more = at.size > 1 || [...found.values()].some((x) => x.query === query && x.measure !== measure);
    out.push({
      kind: "use",
      message: `“${said}”${more ? ` and other figures of ${query} open` : " opens"} nothing when pressed (${query}): ${how}.`,
    });
  }
  for (const { on, numbers } of charts) {
    // The query and measure most of its numbers are: a few alike by chance aren't its figures.
    const hits = new Map<string, { of: Of; values: Set<number> }>();
    for (const n of numbers)
      for (const of of raw.get(n) ?? []) {
        const which = `${of.query}:${of.measure}`;
        const had = hits.get(which) ?? { of, values: new Set<number>() };
        had.values.add(n);
        hits.set(which, had);
      }
    const [best] = [...hits.values()].sort((a, b) => b.values.size - a.values.size);
    const first = best?.of;
    if (!best || !first || !shut(first) || !inSight(on)) continue;
    if (best.values.size < Math.max(2, Math.min(ENOUGH, first.rows))) continue;
    out.push({
      kind: "use",
      message: `The chart on ${on.id ? `#${on.id}` : `<${on.localName}>`} draws ${first.query}'s figures and its points open nothing: give opendash.chart a third argument, (p) => q.opens(p.index, "${first.measure}").`,
    });
  }
  if (dead.length)
    out.push({
      kind: "use",
      message: `${dead.length === 1 ? "A mark is" : `${dead.length} marks are`} there to open rows and would open none: only q.show and q.opens make one, each time the answer changes.`,
    });
  return out;
}
