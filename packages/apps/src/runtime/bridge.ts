// The frame side of the bridge: JSON-RPC 2.0 over postMessage, in MCP Apps' shape. The frame has no network, so every
// read goes through the OpenDash page around it. Replies are accepted only from that page (the parent window).
import { FRAME_METHODS } from "../protocol";

// From a random start: a reply meant for an earlier document in this frame (it reloaded) never matches a request here.
let nextId = Math.floor(Math.random() * 2 ** 40);
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const parent = window.parent;
const post = parent.postMessage.bind(parent);

window.addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const m = e.data as { jsonrpc?: string; id?: number; result?: unknown; error?: { message: string } };
  if (m?.jsonrpc !== "2.0" || typeof m.id !== "number") return;
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  if (m.error) p.reject(new Error(m.error.message));
  else p.resolve(m.result);
});

export function callTool<T>(name: string, args: unknown): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    post({ jsonrpc: "2.0", id, method: FRAME_METHODS.call, params: { name, arguments: args } }, "*");
  });
}

export function notify(method: string, params: unknown): void {
  post({ jsonrpc: "2.0", method, params }, "*");
}

export const mark = (name: string) => notify(FRAME_METHODS.mark, { name, t: Math.round(performance.now()) });

/**
 * Whether what runs now is the person's doing: it runs while a real press, key or choice is being handled, or right
 * after a change that one made was saved. It's what a page's own writes wait for, so an App never changes a record as
 * it opens or on a timer, however recently something was pressed. Heard on the window before any of the App's code
 * runs, and only from real events: one a script makes isn't trusted. A guard against an App's mistakes; the server
 * guards the records themselves.
 */
let handling = false;
/** Which press it is: what one of them saved is undone as one. */
let latest = 0;
let current = 0;
export const pressNumber = (): number => current;
const later = window.setTimeout.bind(window);
/** Until the browser's next task: what's being handled now, and what waits on it, still count as the press. */
export const asPressed = (press = latest): void => {
  handling = true;
  current = press;
  later(() => {
    handling = false;
  }, 0);
};
const TICKED = /^(?:checkbox|radio)$/;
const PRESSES = ["pointerdown", "pointerup", "click", "dblclick", "keydown", "keyup", "input", "change", "drop"];
for (const type of PRESSES) {
  window.addEventListener(
    type,
    (e) => {
      if (!e.isTrusted) return;
      // A script that ticks a box makes the browser say `input` and `change` itself: a person's tick is a click first.
      if ((type === "input" || type === "change") && e.target instanceof HTMLInputElement && TICKED.test(e.target.type))
        return;
      if (type === "pointerdown" || (type === "keydown" && !(e as KeyboardEvent).repeat)) latest += 1;
      asPressed();
    },
    { capture: true, passive: true },
  );
}
export const pressedNow = (): boolean => handling;
/** Runs what a page draws for an answer: however it came to be drawn, drawing is nobody's press. */
export const unpressed = (run: () => void): void => {
  const was = handling;
  handling = false;
  try {
    run();
  } finally {
    handling = was;
  }
};
// A timer already due can run before the one above ends the press (a page's own changed a record that way, one press in
// five). The press's handler and what it awaits are done by the time any timer runs: so each ends the press first.
for (const name of ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"] as const) {
  const real = window[name] as ((fn: unknown, ...rest: unknown[]) => number) | undefined;
  if (!real) continue;
  Object.defineProperty(window, name, {
    configurable: false,
    writable: false,
    value: (fn: unknown, ...rest: unknown[]) =>
      // Not a function is a string to run, which the page's policy refuses anyway.
      real.call(
        window,
        typeof fn === "function"
          ? (...args: unknown[]) => {
              handling = false;
              fn.apply(window, args);
            }
          : fn,
        ...rest,
      ),
  });
}
