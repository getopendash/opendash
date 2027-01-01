/**
 * The page used, not only looked at: in the hidden copy that's thrown away after, one of each kind of button is
 * pressed and one shape of each drawing pointed at, and what a person would meet is said in words the analyst can fix.
 * A month once changed a list's heading and never its rows: the picture of it was fine.
 *
 * Nothing is saved by it: a press a script makes isn't a person's (`pressedNow`), and the copy's own page lets it read
 * only. Another screen of the App is tried when the analyst asks to see it.
 */
import { triedToCopy } from "./finish/copy";
import { triedToSave } from "./finish/saved";
import type { ProbeFinding } from "./probe";

type States = Record<string, { state: string; error?: string }>;
/** A page has a few kinds of controls; the whole trial keeps well inside the time the analyst waits for it. */
const KINDS = 10;
const BUDGET_MS = 7_000;
const ANSWER_MS = 3_000;

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inSight = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden";
};
const wordsOf = (el: Element) =>
  (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60) ||
  `<${el.localName}>`;
/**
 * Buttons that do the same to another record are one kind: where they stand, and the names of the data they carry; for
 * one that carries none, its words ("Export" beside "Refresh").
 */
const kindOf = (el: Element) => {
  const data = el.getAttributeNames().filter((a) => a.startsWith("data-") && !/^data-(?:od-|hint)/.test(a));
  return [
    el.localName,
    el.id || el.parentElement?.closest("[id]:not(#root)")?.id || "",
    ...data,
    el.getAttribute("data-act") ?? (el.id || data.length ? "" : wordsOf(el)),
  ].join(" ");
};
const press = (el: Element) =>
  el instanceof HTMLElement
    ? el.click()
    : el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
/** What a press may change without writing to the page. */
const inFields = (root: Element) =>
  [...root.querySelectorAll<HTMLInputElement>("input, textarea, select")]
    .map((f) => `${f.value}${f.checked}`)
    .join("|");
const already = '[aria-pressed="true"], [aria-selected="true"], [aria-current]:not([aria-current="false"])';
/** Not a way to another screen (looked at by name), nor one of the kit's own pieces (tried with the kit). */
const tried = (el: Element) => !el.closest(`nav, [role="tablist"], [class^="od-"], [data-od-figure], ${already}`);

/** What happens to the page while something is done to it: whether anything of it changed at all. */
async function during(root: Element, act: () => void, done: () => Promise<unknown>): Promise<boolean> {
  let changed = false;
  const fields = inFields(root);
  // A browser gives the focus to no frame nobody has pressed in: that it was asked to is what counts.
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (how) {
    changed = true;
    focus.call(this, how);
  };
  const seen = new MutationObserver(() => {
    changed = true;
  });
  const scrolled = () => {
    changed = true;
  };
  seen.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  window.addEventListener("scroll", scrolled, true);
  try {
    act();
    await done();
    if (seen.takeRecords().length || inFields(root) !== fields) changed = true;
  } finally {
    HTMLElement.prototype.focus = focus;
    seen.disconnect();
    window.removeEventListener("scroll", scrolled, true);
  }
  return changed;
}

export async function tryOut(root: Element, states: () => States): Promise<ProbeFinding[]> {
  const out: ProbeFinding[] = [];
  const until = performance.now() + BUDGET_MS;
  const failing = () =>
    new Set(
      Object.entries(states())
        .filter(([, s]) => s.state === "error")
        .map(([id]) => id),
    );
  /** Whether everything that was asked for has come, within what one press may take. */
  const answered = async (): Promise<boolean> => {
    const end = Math.min(performance.now() + ANSWER_MS, until);
    for (let quiet = 0; quiet < 2; ) {
      if (performance.now() > end) return false;
      await tick(120);
      quiet = Object.values(states()).some((s) => s.state === "loading") ? 0 : quiet + 1;
    }
    return true;
  };

  // Drawings first, as they were before anything was pressed.
  const drawings = [...root.querySelectorAll<Element>('svg, [role="img"]')].filter((d) => {
    const r = d.getBoundingClientRect();
    return (
      r.width >= 120 &&
      r.height >= 16 &&
      !d.closest('[class^="od-"]') &&
      inSight(d) &&
      !d.parentElement?.closest('svg, [role="img"]')
    );
  });
  const mute: Element[] = [];
  const kinds = new Set<string>();
  for (const d of drawings) {
    const kind = `${d.localName} ${d.getAttribute("class") ?? d.id}`;
    if (kinds.has(kind) || kinds.size >= 6) continue;
    kinds.add(kind);
    if (d.closest("[data-hint], [title]") || d.querySelector("[data-hint], [title], title")) continue;
    const shape = [...d.querySelectorAll("*")].filter((s) => !(s instanceof SVGTextElement) && inSight(s)).at(-1) ?? d;
    const r = shape.getBoundingClientRect();
    const at = { bubbles: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    const says = await during(
      document.body,
      () => {
        for (const type of ["pointerover", "pointermove"]) shape.dispatchEvent(new PointerEvent(type, at));
        for (const type of ["mouseover", "mousemove"]) shape.dispatchEvent(new MouseEvent(type, at));
        // These two are heard only by what they happen to: the shape, and each thing around it.
        for (let el: Element | null = shape; el && el !== root; el = el.parentElement) {
          el.dispatchEvent(new PointerEvent("pointerenter", { ...at, bubbles: false }));
          el.dispatchEvent(new MouseEvent("mouseenter", { ...at, bubbles: false }));
        }
      },
      // Long enough for one that waits before it speaks.
      () => tick(350),
    );
    if (!says) mute.push(d);
  }
  if (mute.length)
    out.push({
      kind: "use",
      message: `${mute.length === 1 ? "A drawing says" : `${mute.length} kinds of drawing say`} nothing when pointed at: ${mute
        .slice(0, 3)
        .map((d) => `“${wordsOf(d)}”`)
        .join(", ")}. Put data-hint on its marks: what each is, and its figures.`,
    });

  // What's drawn on a canvas changes with nothing on the page to show for it.
  const unseen = root.querySelector("canvas") !== null;
  const done = new Set<string>();
  while (done.size < KINDS && performance.now() < until) {
    const next = [...root.querySelectorAll<Element>('button, summary, [role="button"]')].find(
      (el) => !done.has(kindOf(el)) && !(el as HTMLButtonElement).disabled && inSight(el) && tried(el),
    );
    if (!next) break;
    done.add(kindOf(next));
    const words = wordsOf(next);
    const before = failing();
    const asked = triedToSave() + triedToCopy();
    const opened = new Set(document.querySelectorAll("dialog[open]"));
    let all = false;
    const changed = await during(
      document.body,
      () => press(next),
      async () => {
        all = await answered();
      },
    );
    const now = states();
    const failed = [...failing()].filter((id) => !before.has(id));
    for (const id of failed)
      out.push({
        kind: "use",
        message: `Pressing “${words}” failed: ${id === "app" ? "the script" : id.replace(/^query:/, "")} said “${now[id]?.error ?? "unknown"}”, and the page went on showing what it had before.`,
      });
    if (!all) {
      // What comes late would be taken for the next press's.
      if (performance.now() < until)
        out.push({
          kind: "use",
          message: `Pressing “${words}” had no answer after ${ANSWER_MS / 1000} seconds, and the rest wasn't tried.`,
        });
      break;
    }
    if (!failed.length && !changed && !unseen && triedToSave() + triedToCopy() === asked)
      out.push({ kind: "use", message: `Pressing “${words}” does nothing that can be seen.` });
    for (const d of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) if (!opened.has(d)) d.close();
  }
  return out;
}
