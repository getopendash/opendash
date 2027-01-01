/**
 * The render check, measured in the frame (an App once drew overlapping pieces with the analyst
 * open): once the App's answers have settled, what a person would see go wrong at this width, in words the analyst
 * can fix: the page scrolling sideways (and what's too wide), pieces overlapping their neighbours, text cut off, a
 * query that came back empty or failed, an error. Heuristics, so each finding names what it measured; an overlay the
 * App meant (a popover, a sticky panel) is positioned, and positioned elements are left out.
 */

import type { OpenSpeed } from "../protocol";

export interface ProbeFinding {
  kind: "overflow" | "overlap" | "clipped" | "empty" | "failed" | "error" | "use" | "speed";
  message: string;
}

/** A query slower than this in the warehouse is said: a person waits that long each time its answer isn't kept. */
export const SLOW_QUERY_MS = 2_000;

/**
 * What makes the App slow to show its numbers, from how its answers came in (one App asked in
 * three rounds, each waiting for the one before, and took ten seconds for queries that would have taken two together;
 * another's two queries took ten seconds each in the warehouse). A query's time is the warehouse's own, kept with its
 * answer, so it says the same whether the answer was just run or read again.
 */
export function speedFindings(speed: OpenSpeed | null): ProbeFinding[] {
  if (!speed) return [];
  const out: ProbeFinding[] = [];
  if (speed.rounds > 1) {
    out.push({
      kind: "speed",
      message: `Its queries were asked for in ${speed.rounds} rounds, each waiting for the one before, so it opens as slowly as their times added up. Ask for everything a screen needs when it mounts: a piece that needs only the record's key or a filter's value takes it as a prop and asks at once, never after another query's rows arrive. (A record picked from a list's first row is the one round that has to wait.)`,
    });
  }
  for (const { query, ms } of speed.slowest.filter((q) => q.ms >= SLOW_QUERY_MS).slice(0, 5)) {
    out.push({
      kind: "speed",
      message: `${query} took ${(ms / 1000).toFixed(1)} s in the warehouse: everyone who opens the App waits that long when its answer isn't kept. Make it cheaper (a narrower period, fewer joins, a dataset that already groups it).`,
    });
  }
  return out;
}

/** A piece of the page in words: its tag, its first class names, the start of its text. */
function describe(el: Element): string {
  const cls = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  return `<${el.tagName.toLowerCase()}${cls ? ` class="${cls}"` : ""}>${text ? ` “${text}${text.length >= 40 ? "…" : ""}”` : ""}`;
}

/** Put where it is on purpose: out of the flow, or the kit's pinned column, which other columns pass under. */
const positioned = (el: Element) => {
  if (el.classList.contains("od-pin")) return true;
  const p = getComputedStyle(el).position;
  return p === "absolute" || p === "fixed" || p === "sticky";
};
const visible = (r: DOMRect) => r.width > 1 && r.height > 1;

const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
/**
 * The button or tab that says these words, as someone would find it: the whole of what it says (or its label), or else
 * the first one that begins with them ("Needs attention 30").
 */
export function buttonSaying(root: Element, words: string): HTMLElement | null {
  const wanted = plain(words);
  if (!wanted) return null;
  const all = [
    ...root.querySelectorAll<HTMLElement>('button, summary, [role="tab"], [role="button"], [role="link"]'),
  ].filter((el) => visible(el.getBoundingClientRect()) && !(el as HTMLButtonElement).disabled);
  return (
    all.find((el) => plain(el.textContent) === wanted || plain(el.getAttribute("aria-label")) === wanted) ??
    all.find((el) => plain(el.textContent).startsWith(wanted)) ??
    null
  );
}

/** Where an element's words are seen: no further than the box that cuts them off (a long name behind its "…" ends there). */
const words = (cell: Element) => {
  const range = document.createRange();
  range.selectNodeContents(cell);
  const all = range.getBoundingClientRect();
  let [left, right] = [all.left, all.right];
  for (let el: Element | null = cell; el; el = el.children.length === 1 ? el.firstElementChild : null) {
    if (getComputedStyle(el).overflowX === "visible") continue;
    const box = el.getBoundingClientRect();
    left = Math.max(left, box.left);
    right = Math.min(right, box.right);
  }
  return new DOMRect(left, all.top, Math.max(0, right - left), all.height);
};
const said = (cell: Element) => (cell.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 30);

/** Less room than this between two columns' words and they read as one: "$18,890Oct 28, 2026". */
const COLUMN_GAP = 6;
/** Words of neighbouring columns with no room between them, once a table: a column to the right beside one to the left. */
function runTogether(root: Element, at: string): ProbeFinding[] {
  const out: ProbeFinding[] = [];
  for (const table of [...root.querySelectorAll('table, [role="table"], [role="grid"]')].slice(0, 12)) {
    let found: [Element, Element] | null = null;
    for (const row of [...table.querySelectorAll('tr, [role="row"]')].slice(0, 12)) {
      const cells = [...row.children].filter((c) => said(c) && !positioned(c));
      for (let i = 0; i + 1 < cells.length && !found; i += 1) {
        const [a, b] = [cells[i] as Element, cells[i + 1] as Element];
        const [l, r] = [words(a), words(b)];
        if (!visible(l) || !visible(r) || Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) < 4) continue;
        if (r.left >= l.left && r.left - l.right < COLUMN_GAP) found = [a, b];
      }
      if (found) break;
    }
    if (found) {
      out.push({
        kind: "overlap",
        message: `A table's columns run together ${at}: “${said(found[0])}” and “${said(found[1])}” have no room between them. Give every column space on both sides.`,
      });
    }
  }
  return out;
}

/**
 * Words put somewhere on purpose (a scale's labels) that lie on each other: every other positioned thing may cover what
 * it likes, but two labels of one scale can't be read there.
 */
function labelsOver(root: Element, at: string): ProbeFinding[] {
  const out: ProbeFinding[] = [];
  const scales = new Set<Element>();
  for (const el of [...root.querySelectorAll<HTMLElement>("*")].slice(0, 4000))
    if (
      el.parentElement &&
      !el.children.length &&
      (el.textContent ?? "").trim() &&
      getComputedStyle(el).position === "absolute"
    )
      scales.add(el.parentElement);
  for (const scale of scales) {
    const labels = [...scale.children]
      .filter((c) => !c.children.length && said(c) && getComputedStyle(c).position === "absolute")
      .slice(0, 80)
      .map((c) => ({ text: said(c).slice(0, 30), r: words(c) }))
      .filter((l) => visible(l.r));
    let over: [string, string] | null = null;
    for (const [i, a] of labels.entries()) {
      const b = labels
        .slice(i + 1)
        .find(
          (b) =>
            Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 &&
            Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 3,
        );
      if (!b) continue;
      over = [a.text, b.text];
      break;
    }
    if (!over) continue;
    out.push({
      kind: "overlap",
      message: `The labels “${over[0]}” and “${over[1]}” lie on each other ${at}: leave some out when there's no room for them.`,
    });
    if (out.length >= 2) break;
  }
  return out;
}

/**
 * What's wrong on this page at its width. `states` is each query's last state (from the App's readiness), so an empty
 * or failed one is named too.
 */
export function probe(
  root: Element,
  states: Record<string, { state: string; error?: string }>,
  width: number,
): ProbeFinding[] {
  const out: ProbeFinding[] = [];
  const at = `at ${width}px`;
  const doc = document.documentElement;
  const elements = [...root.querySelectorAll("*")].slice(0, 2500);

  // Sideways: the page wider than the window, and the outermost things that make it so.
  if (doc.scrollWidth > window.innerWidth + 1) {
    const wide = elements
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return visible(r) && r.right > window.innerWidth + 1 && !positioned(el);
      })
      .filter((el, _i, all) => !all.some((o) => o !== el && o.contains(el)))
      .slice(0, 3);
    out.push({
      kind: "overflow",
      message: `The page scrolls sideways ${at} (${doc.scrollWidth}px wide): ${wide.map(describe).join("; ") || "something"} reaches past its edge.`,
    });
  }

  // Overlaps: neighbours in the same parent whose boxes cross (laid out, not positioned on purpose).
  const seen = new Set<string>();
  for (const parent of [root, ...elements]) {
    // A drawing's shapes lie on each other on purpose (a label in its bar): only its words may not cross.
    const drawing = parent instanceof SVGElement;
    const kids = [...parent.children].filter((k) => !positioned(k) && (!drawing || k instanceof SVGTextElement));
    if (kids.length < 2 || kids.length > 60) continue;
    // Words that wrap have a box on each line: the one round them all covers whatever stands beside them.
    const boxes = kids.flatMap((k) => [...k.getClientRects()].map((r) => ({ k, r }))).filter((b) => visible(b.r));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a || !b || a.k === b.k) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 4 && h > 4) {
          const key = `${describe(a.k)}|${describe(b.k)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            kind: "overlap",
            message: `${describe(a.k)} and ${describe(b.k)} overlap ${at} (${Math.round(w)}×${Math.round(h)}px).`,
          });
        }
      }
    }
    if (out.filter((f) => f.kind === "overlap").length >= 5) break;
  }

  out.push(...runTogether(root, at), ...labelsOver(root, at));

  // A table's words cut short: "Export to CSV…" on most rows says nothing. By column, once each.
  const cut = new Map<string, { cut: number; rows: number }>();
  for (const cell of root.querySelectorAll<HTMLElement>("[data-od-cell][data-od-col]")) {
    const box = cell.getBoundingClientRect();
    if (!box.width || !(cell.textContent ?? "").trim()) continue;
    const name = cell.dataset.odCol as string;
    const had = cut.get(name) ?? { cut: 0, rows: 0 };
    had.rows += 1;
    // Its last word gone still reads; a fifth of it gone doesn't.
    if (cell.scrollWidth > cell.clientWidth * 1.2) had.cut += 1;
    cut.set(name, had);
  }
  for (const [name, c] of cut) {
    if (c.cut < 3 || c.cut * 2 < c.rows) continue;
    out.push({
      kind: "clipped",
      message: `The table's "${name}" is cut short ${at} on ${c.cut} of the ${c.rows} rows shown: show fewer columns, or put those words on a line of their own.`,
    });
  }

  // Cut off: a box that hides overflow and has more than it shows, without saying so with an ellipsis or a scroll.
  for (const el of elements) {
    if (out.filter((f) => f.kind === "clipped").length >= 5) break;
    const s = getComputedStyle(el);
    const hides = (v: string) => v === "hidden" || v === "clip";
    if (!(hides(s.overflowX) || hides(s.overflowY)) || s.textOverflow === "ellipsis") continue;
    // Text hidden on purpose for a screen reader (a 1px clipped box) is never "cut off".
    if (
      el.clientWidth <= 1 ||
      el.clientHeight <= 1 ||
      s.clip === "rect(0px, 0px, 0px, 0px)" ||
      s.clipPath === "inset(50%)"
    )
      continue;
    if (!(el.textContent ?? "").trim()) continue;
    const cutX = hides(s.overflowX) && el.scrollWidth > el.clientWidth + 2;
    const cutY = hides(s.overflowY) && el.scrollHeight > el.clientHeight + 2;
    if (cutX || cutY) {
      out.push({ kind: "clipped", message: `${describe(el)} is cut off ${at}: its content is bigger than its box.` });
    }
  }

  // Answers: an App query that came back empty or failed, and the App's own errors.
  for (const [id, s] of Object.entries(states)) {
    const query = id.startsWith("query:") ? id.slice("query:".length) : id;
    if (s.state === "empty") out.push({ kind: "empty", message: `${query} returned no rows ${at}.` });
    else if (s.state === "error")
      out.push({
        kind: id === "app" ? "error" : "failed",
        message:
          id === "app" ? `The App hit an error: ${s.error ?? "unknown"}.` : `${query} failed: ${s.error ?? "unknown"}.`,
      });
  }
  return out;
}
