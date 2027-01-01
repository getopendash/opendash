/**
 * A page's `<input type="date">`, with a month under it in the page's own look. Typing a date works as it did; the
 * month opens with a press or Alt and the down arrow, takes the field's `min` and `max`, and sets the field as if the
 * person had typed it. An empty one opens on today's month, or on the day the page gives in `data-start` (data that
 * ends before today). On a touch screen the phone's own picker stays.
 */
import { beside, choose, closes, finger, layer, over, piece } from "./layer";

const CSS = `
.month { width: 268px; padding: 12px; border: 1px solid var(--od-line); border-radius: var(--od-corner); background: var(--od-ground); color: var(--od-ink); box-shadow: 0 10px 30px -8px rgb(0 0 0 / .32), 0 2px 6px rgb(0 0 0 / .1); animation: od-in .13s ease-out; }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.title { font-weight: 600; }
.turn { width: 30px; height: 30px; border-radius: min(7px, var(--od-corner)); text-align: center; }
.days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 1px; }
.week { text-align: center; font-size: 11.5px; opacity: .6; padding: 4px 0; }
.day { height: 33px; border-radius: min(7px, var(--od-corner)); text-align: center; font-variant-numeric: tabular-nums; }
.day:hover, .turn:hover, .foot button:hover { background: color-mix(in srgb, var(--od-ink) 11%, transparent); }
.day[aria-pressed=true] { background: var(--od-ink); color: var(--od-ground); font-weight: 600; }
.day[aria-current=date] { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--od-ink) 45%, transparent); }
.day:disabled { opacity: .3; cursor: default; background: none; }
.foot { display: flex; justify-content: space-between; margin-top: 8px; padding-top: 8px; border-top: 1px solid color-mix(in srgb, var(--od-ink) 14%, transparent); }
.foot button { padding: 5px 9px; border-radius: min(7px, var(--od-corner)); }
button:focus-visible { outline: 2px solid var(--od-ink); outline-offset: 1px; }
`;
const two = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const said = (d: Date, how: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...how, timeZone: "UTC" }).format(d);
/** Today where the person is. */
const today = () => {
  const now = new Date();
  return iso(day(now.getFullYear(), now.getMonth(), now.getDate()));
};

/** Draws the open month again for what was typed in its field. */
let typed = () => {};
/** As the browser sets it: a field the kit draws (React's) hears of a change only when its own setter is passed by. */
const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set as (v: string) => void;

function openMonth(field: HTMLInputElement, into: boolean) {
  over.open?.close(false);
  const l = layer("od-month", field, CSS);
  const box = piece("div", "month", "", {
    role: "dialog",
    "aria-label": field.getAttribute("aria-label") ?? field.labels?.[0]?.textContent?.trim() ?? "Pick a day",
  });
  l.root.append(box);
  const dated = (d: string) => new Date(`${d}T00:00:00Z`);
  const within = (d: string) => (!field.min || d >= field.min) && (!field.max || d <= field.max);
  /** The day itself, or the nearest one that can be picked. */
  const nearest = (d: string) =>
    dated(field.min && d < field.min ? field.min : field.max && d > field.max ? field.max : d);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(field.dataset.start ?? "") ? field.dataset.start : undefined;
  let at = nearest(field.value || start || today());
  const stop = closes(l, field, (back) => close(back));
  const close = (back: boolean) => {
    if (over.open !== me) return;
    over.open = null;
    stop();
    l.remove();
    if (back && field.isConnected) field.focus({ preventScroll: true });
  };
  const set = (value: string) => {
    close(true);
    if (field.value !== value) choose(field, () => setValue.call(field, value));
  };
  let place: (() => void) | null = null;
  /** `focus`: the day it's on, or the button pressed to turn the month, which was drawn again. */
  const draw = (focus = false) => {
    const turned = l.root.activeElement?.classList.contains("turn")
      ? l.root.activeElement.getAttribute("aria-label")
      : null;
    box.textContent = "";
    const [y, m] = [at.getUTCFullYear(), at.getUTCMonth()];
    const head = piece("div", "head");
    const turn = (by: number, words: string, glyph: string) => {
      const b = piece("button", "turn", glyph, { type: "button", "aria-label": words });
      // A month with no day to pick isn't turned to.
      b.disabled =
        by < 0
          ? Boolean(field.min) && iso(day(y, m, 0)) < field.min
          : Boolean(field.max) && iso(day(y, m + 1, 1)) > field.max;
      b.addEventListener("click", () => {
        at = nearest(iso(day(y, m + by, 1)));
        draw();
      });
      return b;
    };
    head.append(
      turn(-1, "The month before", "‹"),
      piece("span", "title", said(at, { month: "long", year: "numeric" }), { "aria-live": "polite" }),
      turn(1, "The month after", "›"),
    );
    const days = piece("div", "days");
    for (const w of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"])
      days.append(piece("span", "week", w, { "aria-hidden": "true" }));
    const last = day(y, m + 1, 0).getUTCDate();
    const lead = (day(y, m, 1).getUTCDay() + 6) % 7;
    let here: HTMLButtonElement | null = null;
    for (let d = 1; d <= last; d++) {
      const on = day(y, m, d);
      const value = iso(on);
      const b = piece("button", "day", String(d), {
        type: "button",
        tabindex: value === iso(at) ? "0" : "-1",
        "aria-label": said(on, { weekday: "long", month: "long", day: "numeric", year: "numeric" }),
        "aria-pressed": String(value === field.value),
      });
      if (d === 1) b.style.gridColumnStart = String(lead + 1);
      if (value === today()) b.setAttribute("aria-current", "date");
      b.disabled = !within(value);
      b.addEventListener("click", () => set(value));
      if (value === iso(at)) here = b;
      days.append(b);
    }
    days.addEventListener("keydown", (e) => {
      const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      const months = { PageUp: -1, PageDown: 1 }[e.key];
      if (!by && !months) return;
      e.preventDefault();
      e.stopPropagation();
      const to = by
        ? day(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + by)
        : day(y, m + (months as number), Math.min(at.getUTCDate(), day(y, m + (months as number) + 1, 0).getUTCDate()));
      at = nearest(iso(to));
      draw(true);
    });
    const foot = piece("div", "foot");
    const now = piece("button", "", "Today", { type: "button" });
    now.disabled = !within(today());
    now.addEventListener("click", () => set(today()));
    foot.append(now);
    if (!field.required) {
      const none = piece("button", "", "Clear", { type: "button" });
      none.addEventListener("click", () => set(""));
      foot.append(none);
    }
    box.append(head, days, foot);
    if (place) place();
    else place = beside(l, field, box);
    const again = turned
      ? [...head.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === turned && !b.disabled)
      : null;
    if (focus || turned) (again ?? here)?.focus();
  };
  box.addEventListener("mousedown", (e) => e.preventDefault());
  // Tabbed past its end, or back past its start, it closes and the field's neighbour is next, as with a menu.
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const stops = [...box.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([tabindex="-1"])')];
    if (l.root.activeElement === stops.at(e.shiftKey ? 0 : -1)) close(true);
  });
  const me = {
    of: field,
    close,
    again: (to: HTMLElement) => to instanceof HTMLInputElement && openMonth(to, l.root.activeElement !== null),
  };
  over.open = me;
  typed = () => {
    if (field.value) at = nearest(field.value);
    draw();
  };
  draw(into);
}

const ours = (t: EventTarget | null) =>
  t instanceof HTMLInputElement && t.type === "date" && !t.disabled && !t.readOnly ? t : null;

export function finishDates() {
  window.addEventListener(
    "click",
    (e) => {
      const field = ours(e.target);
      if (!field || finger.last || over.open?.of === field) return;
      openMonth(field, false);
    },
    true,
  );
  const native = HTMLInputElement.prototype.showPicker;
  HTMLInputElement.prototype.showPicker = function () {
    if (!ours(this) || finger.last) native?.call(this);
    else if (over.open?.of !== this) openMonth(this, false);
  };
  window.addEventListener("input", (e) => e.target === over.open?.of && ours(e.target) && typed(), true);
  window.addEventListener(
    "keydown",
    (e) => {
      const field = ours(e.target);
      if (field && e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        openMonth(field, true);
      } else if (field && over.open?.of === field && e.key === "Tab") over.open.close(false);
    },
    true,
  );
}
