/**
 * What the frame draws over an App's page (an opened select's menu, a calendar, a hint, a notice): each in a shadow
 * root of its own, in the browser's top layer, so no rule of the App's reaches inside by accident and nothing on the
 * page covers it or cuts it off. What it does take is the App's look where it stands: the type, the ink, the ground,
 * the line and the corner of the control it belongs to. An App that wants it otherwise styles its parts
 * (`od-menu::part(option)`).
 */
const shadowOf = Element.prototype.attachShadow;

/** How opaque a computed colour is: "rgba(0, 0, 0, 0)" and "oklch(… / 0.4)" say it last. */
const opaque = (colour: string): boolean => {
  const alpha = /^rgba\(.*,\s*([\d.]+)\s*\)$/.exec(colour)?.[1] ?? /\/\s*([\d.]+%?)\s*\)$/.exec(colour)?.[1];
  return (
    colour !== "transparent" && (alpha === undefined || Number.parseFloat(alpha) >= (alpha.endsWith("%") ? 99 : 0.99))
  );
};
/** The ground an element stands on: its own colour, or the first one behind it that hides what's under it. */
export const groundOf = (el: Element): string => {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const colour = getComputedStyle(at).backgroundColor;
    if (opaque(colour)) return colour;
  }
  return "Canvas";
};

export interface Layer {
  host: HTMLElement;
  root: ShadowRoot;
  /** Whether it's still on the page: an App may have written over where it stood. */
  there(): boolean;
  remove(): void;
}

const BASE = `
:host { all: initial !important; position: fixed !important; inset: auto !important; left: var(--od-x, 0) !important; top: var(--od-y, 0) !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; overflow: visible !important; color: var(--od-ink) !important; font: var(--od-font) !important; z-index: 2147483000 !important; -webkit-font-smoothing: antialiased; font-variant-numeric: tabular-nums !important; }
* { box-sizing: border-box; }
button, input { font: inherit; color: inherit; letter-spacing: inherit; }
button { border: 0; background: none; padding: 0; cursor: pointer; text-align: start; }
@keyframes od-in { from { opacity: 0; transform: translateY(var(--od-from, -4px)); } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;
const sheets = new Map<string, CSSStyleSheet>();
const sheet = (css: string): CSSStyleSheet => {
  const had = sheets.get(css);
  if (had) return had;
  const made = new CSSStyleSheet();
  made.replaceSync(BASE + css);
  sheets.set(css, made);
  return made;
};

/** The dialog in front, or the page: what's outside an open dialog can't be reached while it's open. */
export const front = (at?: Element | null): HTMLElement =>
  at?.closest<HTMLElement>("dialog[open]") ?? document.querySelector<HTMLElement>("dialog:modal") ?? document.body;

/**
 * A layer over the page in the look of `of`. `inverse` swaps its ink and ground: a hint or a notice reads against the
 * page it's over.
 */
export function layer(name: string, of: Element, css: string, inverse = false): Layer {
  const host = document.createElement(name);
  const root = Reflect.apply(shadowOf, host, [{ mode: "closed" }]) as ShadowRoot;
  root.adoptedStyleSheets = [sheet(css)];
  const s = getComputedStyle(of);
  const [ink, ground] = inverse ? [groundOf(of), s.color] : [s.color, groundOf(of)];
  // A field with a border says the App's corner, a square one too; one that's bare says nothing of it.
  const corner = Number.parseFloat(s.borderLeftWidth)
    ? Math.min(Number.parseFloat(s.borderTopLeftRadius) || 0, 14)
    : 10;
  for (const [k, v] of Object.entries({
    "--od-ink": ink,
    "--od-ground": ground,
    "--od-line": `color-mix(in srgb, ${ink} 20%, ${ground})`,
    "--od-corner": `${corner}px`,
    "--od-font": `${s.fontWeight} ${s.fontSize}/1.4 ${s.fontFamily}`,
  }))
    host.style.setProperty(k, v);
  if (document.documentElement.dataset.theme) host.dataset.theme = document.documentElement.dataset.theme;
  front(of).append(host);
  // The top layer, where the browser has one: over a dialog, and over anything the page put on top.
  if ("popover" in host) {
    host.setAttribute("popover", "manual");
    (host as HTMLElement & { showPopover(): void }).showPopover();
  }
  return { host, root, there: () => host.isConnected, remove: () => host.remove() };
}

/**
 * Puts a layer beside an element: under it where it fits (or has `least` to show a list in), else over it, and never
 * past the edge of the page. Given back is what puts it there again once its height has changed: on the same side.
 */
export function beside(l: Layer, of: Element, panel: Element, least = Number.POSITIVE_INFINITY): () => void {
  const gap = 6;
  let below: boolean | null = null;
  const put = () => {
    if (!l.there()) return;
    const box = of.getBoundingClientRect();
    const size = panel.getBoundingClientRect();
    const under = innerHeight - box.bottom - gap - 8;
    const above = box.top - gap - 8;
    below ??= under >= Math.min(size.height, least) || under >= above;
    l.host.style.setProperty("--od-room", `${Math.round(below ? under : above)}px`);
    const tall = panel.getBoundingClientRect().height;
    // One that would reach past the page's own edge ends where its field does.
    const x = box.left + size.width > innerWidth - 32 ? box.right - size.width : box.left;
    const y = below ? box.bottom + gap : box.top - gap - tall;
    l.host.style.setProperty("--od-x", `${Math.round(Math.max(8, Math.min(x, innerWidth - size.width - 8)))}px`);
    l.host.style.setProperty("--od-y", `${Math.round(Math.max(8, Math.min(y, innerHeight - tall - 8)))}px`);
    l.host.style.setProperty("--od-from", below ? "-4px" : "4px");
  };
  put();
  // Safari's first measures of a new layer are taken before its styles are in, now and then for more than a frame: its
  // place follows its size, and its side is decided again until it has settled.
  let settled = performance.now() + 200;
  const sized = new ResizeObserver(() => {
    if (!l.there()) return sized.disconnect();
    if (performance.now() < settled) below = null;
    put();
  });
  sized.observe(panel);
  return () => {
    settled = 0;
    put();
  };
}

/** An element of ours with its text, its part's name (what an App may style) and its attributes. */
export function piece<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  part: string,
  text = "",
  attrs: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (part) {
    el.className = part.split(" ")[0] as string;
    el.setAttribute("part", part);
  }
  if (text) el.textContent = text;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** What's open beside a field of the page, its menu or its month: one at a time. */
export interface Opened {
  of: HTMLSelectElement | HTMLInputElement;
  close(back: boolean): void;
  /** The same over the element that took its field's place, or its field's new choices. */
  again(at: HTMLElement): void;
}
export const over: { open: Opened | null } = { open: null };

/** Whether the last press was a finger's: a phone's own pickers are the better ones, and stay. */
export const finger = { last: false };

/** Something opened over the page and what closes it: a press outside, Escape, the page scrolled or left. */
export function closes(l: Layer, anchor: Element, close: (back: boolean) => void): () => void {
  const away = (e: Event) => {
    // A press on the field's label is a press on the field.
    const its = (at: EventTarget) =>
      at === l.host || at === anchor || (at instanceof HTMLLabelElement && at.control === anchor);
    if (!e.composedPath().some(its)) close(false);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing) return;
    // The dialog it may stand in stays open.
    e.preventDefault();
    e.stopPropagation();
    close(true);
  };
  const scrolled = (e: Event) => {
    if (!e.composedPath().includes(l.host)) close(false);
  };
  const left = () => close(false);
  window.addEventListener("pointerdown", away, true);
  window.addEventListener("keydown", key, true);
  window.addEventListener("scroll", scrolled, true);
  window.addEventListener("resize", left);
  window.addEventListener("blur", left);
  return () => {
    window.removeEventListener("pointerdown", away, true);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("scroll", scrolled, true);
    window.removeEventListener("resize", left);
    window.removeEventListener("blur", left);
  };
}

/** Sets a field as if the person had: its value, then the events a page listens for. */
export function choose(field: HTMLSelectElement | HTMLInputElement, put: () => void) {
  put();
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}
