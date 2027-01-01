/**
 * What a mark says when it's pointed at: `data-hint="May 2025\n42 tickets, 9 urgent"` on any element or shape (the
 * first of several lines is its name). It shows at once, beside the mark, and for the keyboard when the mark has the
 * focus. A `title`, in markup or in a drawing, is shown the same way: the browser's own comes a second late, in the
 * computer's look, and never for the keyboard.
 */
import { front, type Layer, layer, piece } from "./layer";

const CSS = `
:host { pointer-events: none !important; }
.hint { max-width: min(290px, calc(100vw - 16px)); padding: 7px 11px; border-radius: 8px; background: var(--od-ground); color: var(--od-ink); font-size: 13px; font-weight: 400; line-height: 1.4; letter-spacing: 0; white-space: pre-line; overflow-wrap: anywhere; box-shadow: 0 6px 18px -6px rgb(0 0 0 / .4); animation: od-in .1s ease-out; }
.name { display: block; font-weight: 620; }
.does { display: block; margin-top: 3px; opacity: .72; }
`;
/** A mark longer than this is followed along: its middle may be far from the pointer. */
const LONG = 120;
const TITLE_MS = 300;

interface Shown {
  el: Element;
  l: Layer | null;
  box: HTMLElement;
  words: string;
  /** Gives the browser back the title it was kept from showing. */
  back(): void;
  timer: number;
  keyboard: boolean;
  placed: boolean;
}
let shown: Shown | null = null;
/** What was pressed, or closed with Escape: it says no more until the pointer has left it. */
let hushed: Element | null = null;
let pointer = { x: 0, y: 0 };

/** The nearest thing that says something, and its words: a hint before a title. */
function saying(
  target: EventTarget | null,
): { el: Element; words: string; title: Element | null; hint: boolean } | null {
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    const hint = el.getAttribute("data-hint");
    if (hint?.trim()) return { el, words: hint.trim(), title: null, hint: true };
    const words = el.getAttribute("title");
    if (words?.trim()) return { el, words: words.trim(), title: null, hint: false };
    if (el instanceof SVGElement) {
      const title = [...el.children].find((c) => c.localName === "title");
      if (title?.textContent?.trim()) return { el, words: title.textContent.trim(), title, hint: false };
    }
  }
  return null;
}

function put(now: Shown, keyboard: boolean) {
  if (!now.l) return;
  const mark = now.el.getBoundingClientRect();
  const size = now.box.getBoundingClientRect();
  const x = !keyboard && mark.width > LONG ? pointer.x : mark.left + mark.width / 2;
  const tall = !keyboard && mark.height > LONG;
  const top = tall ? pointer.y - 4 : mark.top;
  const over = top - size.height - 8;
  const y = over >= 4 ? over : (tall ? pointer.y + 18 : mark.bottom) + 8;
  now.l.host.style.setProperty(
    "--od-x",
    `${Math.round(Math.max(8, Math.min(x - size.width / 2, innerWidth - size.width - 8)))}px`,
  );
  now.l.host.style.setProperty("--od-y", `${Math.round(Math.max(4, Math.min(y, innerHeight - size.height - 4)))}px`);
}

function hide() {
  if (!shown) return;
  clearTimeout(shown.timer);
  shown.l?.remove();
  shown.back();
  shown = null;
}

function show(target: EventTarget | null, keyboard = false) {
  const found = saying(target);
  if (!found) return hide();
  if (shown?.el === found.el && (shown.words === found.words || !found.hint)) return put(shown, keyboard);
  // From one mark to the next it follows without waiting.
  const following = Boolean(shown?.l);
  hide();
  const { el, words, title } = found;
  const box = piece("div", "hint", "", { role: "tooltip" });
  const [name, ...rest] = words.split("\n");
  if (rest.length) box.append(piece("span", "name", name), rest.join("\n"));
  else box.textContent = words;
  // A mark that stands for a figure is pressed like one: nothing else about a bar says so.
  if (found.hint && el.closest("[data-od-figure]")) box.append(piece("span", "does", "Press to see its rows"));
  let back = () => {};
  if (!found.hint) {
    if (title) title.remove();
    else el.removeAttribute("title");
    // A title may be all the name it has (a button that's an icon): it keeps it meanwhile.
    const nameless = !el.hasAttribute("aria-label") && !el.hasAttribute("aria-labelledby") && !el.textContent?.trim();
    if (nameless) el.setAttribute("aria-label", words);
    back = () => {
      if (nameless && el.getAttribute("aria-label") === words) el.removeAttribute("aria-label");
      if (title) el.prepend(title);
      else if (!el.hasAttribute("title")) el.setAttribute("title", words);
    };
  }
  const now: Shown = { el, l: null, box, words, back, timer: 0, keyboard, placed: false };
  shown = now;
  const draw = () => {
    if (shown !== now) return;
    if (!el.isConnected) return hide();
    now.l = layer("od-hint", front(el), CSS, true);
    now.l.root.append(box);
    put(now, keyboard);
    requestAnimationFrame(() => watch(now));
  };
  if (found.hint || following) draw();
  else now.timer = window.setTimeout(draw, TITLE_MS);
}

/**
 * A page that writes itself again takes the mark away under the pointer: what's there now speaks instead. Put again
 * the first time: Safari's first measure of a new layer is taken before its styles are in.
 */
function watch(now: Shown) {
  if (shown !== now) return;
  if (!now.placed) {
    now.placed = true;
    put(now, now.keyboard);
  }
  if (!now.el.isConnected) {
    const under = document.elementFromPoint(pointer.x, pointer.y);
    hide();
    if (under) show(under);
    return;
  }
  requestAnimationFrame(() => watch(now));
}
/** The descriptions given here, so that one is said anew when its hint has changed and the App's own stays. */
const described = new WeakMap<Element, string>();

export function finishHints() {
  const at = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (rested && (rested.x !== pointer.x || rested.y !== pointer.y)) rested = null;
  };
  // Where the pointer was when the page was scrolled: the browser tells of a move under it that the hand didn't make,
  // and a hint for each row that passes would flicker.
  let rested: typeof pointer | null = null;
  window.addEventListener(
    "pointerover",
    (e) => {
      at(e);
      if (!hushed?.contains(e.target as Node)) hushed = null;
      // A finger says it by pressing, and it stays until the next press.
      if (!hushed && !rested) show(e.target);
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      at(e);
      if (shown?.l) put(shown, false);
      // The page was scrolled under it, which put the last one away.
      else if (!shown && !hushed && !rested && e.pointerType !== "touch") show(e.target);
    },
    { capture: true, passive: true },
  );
  document.documentElement.addEventListener("pointerleave", (e) => e.pointerType !== "touch" && hide());
  const hush = () => {
    hushed = shown?.el ?? hushed;
    hide();
  };
  window.addEventListener("pointerdown", (e) => e.pointerType !== "touch" && hush(), { capture: true, passive: true });
  window.addEventListener(
    "scroll",
    () => {
      rested = pointer;
      // One the keyboard is on may have brought the scroll itself: it goes along.
      if (!shown?.keyboard) hide();
      else if (shown.l) put(shown, true);
    },
    { capture: true, passive: true },
  );
  window.addEventListener("keydown", (e) => e.key === "Escape" && hush(), true);
  window.addEventListener(
    "focusin",
    (e) => {
      const el = e.target as Element;
      if (!el.matches?.(":focus-visible")) return;
      const said = saying(el);
      if (said?.el !== el) return;
      // What the eye gets, a screen reader gets too.
      if (said.hint && (el.getAttribute("aria-description") ?? undefined) === described.get(el)) {
        el.setAttribute("aria-description", said.words);
        described.set(el, said.words);
      }
      show(el, true);
    },
    true,
  );
  window.addEventListener("focusout", () => shown && !shown.el.matches(":hover") && hide(), true);
}
