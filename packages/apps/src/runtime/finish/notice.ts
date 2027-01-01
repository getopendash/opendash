/**
 * What a page says after something was done: that it's kept, with a way back, or that it isn't, with why and a way to
 * try again. The frame says it, so no App can leave a failed save or a list that didn't change unsaid.
 */
import { front, type Layer, layer, piece } from "./layer";

const CSS = `
:host { inset: auto auto 20px 50% !important; transform: translateX(-50%) !important; width: max-content !important; }
.notices { display: flex; flex-direction: column; gap: 8px; width: max-content; max-width: min(460px, calc(100vw - 24px)); }
.notice { display: flex; align-items: center; gap: 14px; padding: 10px 10px 10px 16px; border-radius: 11px; background: var(--od-ground); color: var(--od-ink); font-size: 14px; font-weight: 400; letter-spacing: 0; box-shadow: 0 12px 32px -10px rgb(0 0 0 / .45); animation: od-in .16s ease-out; --od-from: 8px; }
.words { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.words b { font-weight: 620; }
.why { display: block; opacity: .78; font-size: 13px; }
.act { flex: none; padding: 5px 11px; border-radius: 7px; font-weight: 600; background: color-mix(in srgb, var(--od-ink) 16%, transparent); }
.act:hover { background: color-mix(in srgb, var(--od-ink) 27%, transparent); }
.shut { flex: none; width: 26px; height: 26px; border-radius: 7px; text-align: center; opacity: .7; }
.shut:hover { opacity: 1; }
button:focus-visible { outline: 2px solid var(--od-ink); outline-offset: 1px; }
`;
/** Long enough to read it and reach for Undo. */
const KEPT_MS = 7_000;

export interface Notice {
  /** One at a time by this name: a new one takes the last one's place. */
  id: string;
  words: string;
  why?: string;
  problem?: boolean;
  act?: { label: string; run(): void };
}
let notices: Notice[] = [];
/** Each is drawn once: one drawn again would be read out again. */
const boxes = new WeakMap<Notice, HTMLElement>();
let over: Layer | null = null;
let all: HTMLElement | null = null;
let timer = 0;

const putAway = () => {
  over?.remove();
  over = null;
  all = null;
};
/** What was kept goes by itself; a problem doesn't. */
const wait = () => {
  clearTimeout(timer);
  if (!notices.some((n) => !n.problem)) return;
  timer = window.setTimeout(() => {
    notices = notices.filter((n) => n.problem);
    draw();
  }, KEPT_MS);
};
function boxOf(n: Notice): HTMLElement {
  const had = boxes.get(n);
  if (had) return had;
  const box = piece("div", n.problem ? "notice problem" : "notice", "", { role: n.problem ? "alert" : "status" });
  const words = piece("span", "words", n.words);
  if (n.why) words.append(piece("span", "why", n.why));
  box.append(words);
  if (n.act) {
    const act = piece("button", "act", n.act.label, { type: "button" });
    act.addEventListener("click", () => {
      unsay(n.id);
      n.act?.run();
    });
    box.append(act);
  }
  if (n.problem) {
    const shut = piece("button", "shut", "×", { type: "button", "aria-label": "Close" });
    shut.addEventListener("click", () => unsay(n.id));
    box.append(shut);
  }
  boxes.set(n, box);
  return box;
}
function draw() {
  const on = front();
  // Where it stands changes when a dialog opens over the page, or closes.
  if (!notices.length || (over && (!over.there() || over.host.parentElement !== on))) putAway();
  if (!notices.length) return;
  if (!over || !all) {
    over = layer("od-notice", on, CSS, true);
    all = piece("div", "notices");
    over.root.append(all);
    // It waits while it's being read or reached for.
    all.addEventListener("pointerenter", () => clearTimeout(timer));
    all.addEventListener("pointerleave", wait);
    all.addEventListener("focusin", () => clearTimeout(timer));
    all.addEventListener("focusout", wait);
  }
  const now = notices.map(boxOf);
  for (const box of [...all.children]) if (!now.includes(box as HTMLElement)) box.remove();
  for (const [i, box] of now.entries()) if (all.children[i] !== box) all.insertBefore(box, all.children[i] ?? null);
  wait();
}
/** Problems stay until they're closed or put right, at most three of them; of what was kept, the last is said. */
export function say(n: Notice) {
  const had = notices.find((x) => x.id === n.id);
  // The same problem said again is the one that's there.
  if (had && n.problem && had.words === n.words && had.why === n.why) {
    had.act = n.act;
    return;
  }
  const others = notices.filter((x) => x.id !== n.id && (n.problem || x.problem));
  notices = [...others.slice(-2), n];
  draw();
}
export function unsay(id: string) {
  if (!notices.some((n) => n.id === id)) return;
  notices = notices.filter((n) => n.id !== id);
  draw();
}
