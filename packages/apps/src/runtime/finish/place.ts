/**
 * A page's script writes part of itself again for each new answer, and what was there is gone: the focus with it, the
 * words half typed, how far a list was scrolled. This puts the person back where they were.
 *
 * The new markup still goes in as new elements, listeners and all. Keeping the old ones where they look the same (as
 * React does) would leave each its old listeners while the page adds its own again: a button pressed once would save
 * twice.
 */
import { over } from "./layer";
import { say } from "./notice";

const FOCUSED = 'button, input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
const NOT_ITS_OWN = /^data-(?:od-|hint$|note$|open$)/;

/** What an element is called across two writings: its id, else its kind and the data it carries. */
const nameOf = (el: Element): string =>
  el.id
    ? `#${el.id}`
    : [
        el.localName,
        el.getAttribute("name") ?? "",
        ...[...el.attributes]
          .filter((a) => a.name.startsWith("data-") && !NOT_ITS_OWN.test(a.name))
          .map((a) => `${a.name}=${a.value}`)
          .sort(),
      ].join("|");
const alike = (el: Element, within: Element) => {
  const name = nameOf(el);
  return [...within.querySelectorAll(el.localName)].filter((x) => nameOf(x) === name);
};
/** The way from one element to what it's found by again: its name, and which of those of that name it was. */
const remember = (el: Element, within: Element) => {
  const name = nameOf(el);
  const which = alike(el, within).indexOf(el);
  return (): Element | null => {
    const now = [...within.querySelectorAll(el.localName)].filter((x) => nameOf(x) === name);
    return now[which] ?? null;
  };
};

/** What tells one record's controls from the next one's: its key, on the control or on what stands around it. */
const KEY = /^data-(?:.+-)?(?:id|key|record)$/;
function recordOf(el: Element, within: Element): Element | null {
  for (let at: Element | null = el; at && at !== within; at = at.parentElement)
    for (const a of at.attributes)
      if (
        a.value &&
        (KEY.test(a.name) || (at === el && /^data-(?!od-|hint$|note$|open$)/.test(a.name) && /\d/.test(a.value)))
      )
        return at;
  return null;
}
/** The words around a control that are its alone, without those in controls: a row's own, or all there are. */
function wordsAround(el: Element, within: Element): string {
  let at = el;
  while (at !== within && at.parentElement && alike(el, at.parentElement).length === 1) at = at.parentElement;
  const walk = document.createTreeWalker(at, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode())
    if (!walk.currentNode.parentElement?.closest("button, select, textarea"))
      out.push(walk.currentNode.nodeValue ?? "");
  return out.join(" ").replace(/\s+/g, " ").trim();
}
/**
 * The way from a control to the same one of the same record, or to nothing when that can't be told. Two rows' notes
 * look the same to a page: words put in the wrong one would be saved to another customer.
 */
function sameRecord(el: Element, within: Element): () => Element | null {
  const record = recordOf(el, within);
  if (record) {
    const only = alike(record, within).length === 1;
    const name = nameOf(record);
    const inside = record === el ? null : remember(el, record);
    const which = inside ? alike(el, record).indexOf(el) : 0;
    return () => {
      const now = [...within.querySelectorAll(record.localName)].filter((x) => nameOf(x) === name);
      if (!only || now.length !== 1) return null;
      return inside ? (alike(el, now[0] as Element)[which] ?? null) : (now[0] as Element);
    };
  }
  const words = wordsAround(el, within);
  // A search is about no record, and neither is a field whose own typing made the page write itself again.
  const free =
    window.event?.target === el ||
    (el instanceof HTMLInputElement &&
      (el.type === "search" || /search|find|filter/i.test(`${el.placeholder} ${el.getAttribute("aria-label")}`)));
  return () => {
    const now = alike(el, within).filter((x) => free || wordsAround(x, within) === words);
    return now.length === 1 ? (now[0] as Element) : null;
  };
}

const scrolled = new Set<Element>();
/** What was in a field when the person was done with it (Enter, or on to the next): the page's to keep from there. */
const finished = new WeakMap<Element, string>();
const typedIn = (el: Element): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !/^(?:button|checkbox|radio|range|submit|file|color)$/.test(el.type));

function placeIn(box: Element): () => void {
  const at = document.activeElement;
  const back: (() => void)[] = [];
  for (const el of scrolled) {
    if (!el.isConnected) scrolled.delete(el);
    else if (el !== box && box.contains(el) && (el.scrollTop || el.scrollLeft)) {
      const again = remember(el, box);
      const { scrollTop, scrollLeft } = el;
      back.push(() => again()?.scrollTo({ top: scrollTop, left: scrollLeft, behavior: "instant" }));
    }
  }
  // A menu or a month stays open over its own record's field, and closes when that has gone.
  const open = over.open;
  if (open && box.contains(open.of)) {
    const again = open.of === box ? () => box : sameRecord(open.of, box);
    back.push(() => {
      if (over.open !== open) return;
      const now = again();
      if (now) open.again(now as HTMLElement);
      else open.close(false);
    });
  }
  if (at && at !== box && box.contains(at)) {
    const byKeyboard = at.matches(":focus-visible");
    const focus = (el: Element | null | undefined) => {
      (el as HTMLElement | null)?.focus({ preventScroll: true, focusVisible: byKeyboard } as FocusOptions);
      return Boolean(el) && document.activeElement === el;
    };
    if (typedIn(at)) {
      const field = { value: at.value, given: at.defaultValue, from: selectionOf(at) };
      // Asked now: taken off the page, a field says it's finished with by itself.
      const unsaved = field.value.trim() !== "" && field.value !== field.given && finished.get(at) !== field.value;
      const again = sameRecord(at, box);
      back.push(() => {
        const el = again();
        if (el && typedIn(el) && focus(el)) {
          // Words they were typing stay, unless the page itself has put others there.
          if (el.defaultValue === field.given && el.value !== field.value) el.value = field.value;
          if (field.from && el.selectionStart !== null) el.setSelectionRange(...field.from);
        } else if (unsaved)
          say({
            id: "typed",
            problem: true,
            words: "The page changed while you were writing",
            why: `These words weren't saved: “${field.value}”`,
          });
      });
    } else {
      const again = remember(at, box);
      const order = [...box.querySelectorAll(FOCUSED)].indexOf(at);
      back.push(() => {
        // What they pressed is gone (taken, moved, no longer to be pressed): someone on the keyboard goes on from there.
        if (focus(again()) || !byKeyboard || order < 0) return;
        const all = [...box.querySelectorAll(FOCUSED)];
        for (const next of [...all.slice(order), ...all.slice(0, order).reverse()]) if (focus(next)) return;
      });
    }
  }
  return () => {
    for (const step of back) step();
  };
}
function selectionOf(el: HTMLInputElement | HTMLTextAreaElement): [number, number] | null {
  // A date or a number has no selection to read.
  return el.selectionStart === null ? null : [el.selectionStart, el.selectionEnd ?? el.selectionStart];
}

/** Writes an element's markup again, and gives the person their place in it back. It's written whatever happens here. */
export function keepPlace(box: Element, write: () => void) {
  let back: (() => void) | null = null;
  try {
    back = placeIn(box);
  } catch {
    /* the page comes first */
  }
  write();
  try {
    back?.();
  } catch {
    /* the page comes first */
  }
}
export const finishPlaces = () => {
  document.addEventListener("scroll", (e) => e.target instanceof Element && scrolled.add(e.target), {
    capture: true,
    passive: true,
  });
  document.addEventListener(
    "change",
    (e) => e.target instanceof Element && typedIn(e.target) && finished.set(e.target, e.target.value),
    true,
  );
};
