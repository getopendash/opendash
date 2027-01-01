/**
 * Which point of a chart was pressed: what the pointer hit, or beside a line, the nearest place the line has a value
 * (a line's points are a few pixels wide or not drawn at all). And the same from the keyboard: the arrows go from point
 * to point, Enter presses it.
 */
import type { ECharts } from "echarts/core";

export interface Point {
  series: number;
  index: number;
  name: string;
}
type Series = { type?: string; stack?: string; name?: string; data?: unknown[] };

/** A press this far from a line's point still means that point. */
const NEAR = 28;
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);
const seriesOf = (c: ECharts) => listOf((c.getOption() as { series?: unknown })?.series) as Series[];
const held = (item: unknown) =>
  item && typeof item === "object" && !Array.isArray(item) ? (item as { value?: unknown }).value : item;

/** What a point is called, however it was pressed: its own name, or its place along the axis that names places. */
export function nameOf(c: ECharts, series: number, index: number): string {
  const s = seriesOf(c)[series] as (Series & { xAxisIndex?: number; yAxisIndex?: number }) | undefined;
  const item = s?.data?.[index];
  const own = item && typeof item === "object" ? (item as { name?: unknown }).name : undefined;
  if (own) return String(own);
  const o = c.getOption() as { xAxis?: unknown; yAxis?: unknown };
  for (const [axes, at] of [
    [o?.xAxis, s?.xAxisIndex],
    [o?.yAxis, s?.yAxisIndex],
  ] as const) {
    const place = (listOf(axes)[at ?? 0] as { data?: unknown[] } | undefined)?.data?.[index];
    if (place !== undefined) return String(held(place) ?? "");
  }
  return "";
}

/** A chart's points, as many as a check looks at. */
export const pointsOf = (c: ECharts): Point[] =>
  seriesOf(c)
    .flatMap((s, series) =>
      (s.data ?? []).slice(0, 100).map((_, index) => ({ series, index, name: nameOf(c, series, index) })),
    )
    .slice(0, 400);

function nearest(c: ECharts, x: number, y: number): Point | null {
  let best: (Point & { far: number }) | null = null;
  // A stacked line stands on the ones under it.
  const under = new Map<string, number[]>();
  for (const [series, s] of seriesOf(c).entries()) {
    if (s.type !== "line") continue;
    const base = s.stack ? (under.get(s.stack) ?? []) : [];
    for (const [index, item] of (s.data ?? []).entries()) {
      const v = held(item);
      const [across, up] = Array.isArray(v) ? [v[0], v[1]] : [index, v];
      if (up === null || up === undefined || up === "-" || !Number.isFinite(Number(up))) continue;
      const at = Number(up) + (base[index] ?? 0);
      if (s.stack) base[index] = at;
      const px = c.convertToPixel({ seriesIndex: series }, [across as number, at]) as unknown;
      if (!Array.isArray(px) || !px.every(Number.isFinite)) continue;
      const far = Math.hypot(Number(px[0]) - x, Number(px[1]) - y);
      if (far <= NEAR && (!best || far < best.far)) best = { series, index, name: nameOf(c, series, index), far };
    }
    if (s.stack) under.set(s.stack, base);
  }
  return best && { series: best.series, index: best.index, name: best.name };
}

/** Calls `pick` for the point a press means; what it gives back stops it. */
export function onPoint(c: ECharts, pick: (at: Point) => void): () => void {
  // The canvas hears of a press as well as the point it hit, in either order: once both have, the press is beside a
  // line only when it hit nothing.
  let hit: unknown;
  const direct = (p: unknown) => {
    const { componentType, seriesIndex, dataIndex, name, event } = p as {
      componentType?: string;
      seriesIndex?: number;
      dataIndex?: number;
      name?: string;
      event?: { event?: unknown };
    };
    if (componentType !== "series" || seriesIndex === undefined || dataIndex === undefined) return;
    hit = event?.event;
    pick({ series: seriesIndex, index: dataIndex, name: name || nameOf(c, seriesIndex, dataIndex) });
  };
  const canvas = c.getZr();
  const beside = ({ offsetX, offsetY, event }: { offsetX: number; offsetY: number; event?: unknown }) =>
    queueMicrotask(() => {
      if (c.isDisposed() || (event && hit === event)) return;
      const at = nearest(c, offsetX, offsetY);
      if (at) pick(at);
    });
  c.on("click", direct);
  canvas.on("click", beside);
  return () => {
    if (c.isDisposed()) return;
    c.off("click", direct);
    canvas.off("click", beside);
  };
}

/** The arrows along a chart a page drew itself: each point with its tooltip, Enter for what a press does. */
export function byKeyboard(el: HTMLElement, c: ECharts, pick: (at: Point) => void): () => void {
  let at: { series: number; index: number } | null = null;
  if (!el.hasAttribute("tabindex")) el.tabIndex = 0;
  if (!el.hasAttribute("role")) {
    el.setAttribute("role", "application");
    el.setAttribute("aria-roledescription", "chart");
  }
  if (!el.hasAttribute("aria-label"))
    el.setAttribute("aria-label", "Chart. The arrows go along it; Enter opens the rows.");
  // What the arrows are on, for someone who hears the page.
  const heard = document.createElement("span");
  heard.className = "od-sr";
  heard.setAttribute("aria-live", "polite");
  el.append(heard);
  const leave = () => {
    if (at && !c.isDisposed()) {
      c.dispatchAction({ type: "downplay" });
      c.dispatchAction({ type: "hideTip" });
    }
    at = null;
  };
  const key = (e: KeyboardEvent) => {
    if (c.isDisposed()) return;
    if (e.key === "Enter" && at) {
      e.preventDefault();
      pick({ ...at, name: nameOf(c, at.series, at.index) });
      return;
    }
    if (e.key === "Escape") return leave();
    const along = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const across = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!along && !across) return;
    const lanes = seriesOf(c).map((s) => s.data?.length ?? 0);
    const from = at ?? { series: lanes.findIndex((n) => n > 0), index: -1 };
    const series = from.series + (across ?? 0);
    const length = lanes[series] ?? 0;
    if (!length) return;
    e.preventDefault();
    leave();
    at = { series, index: Math.max(0, Math.min(length - 1, from.index + (along ?? (from.index < 0 ? 1 : 0)))) };
    const s = seriesOf(c)[series];
    const value = held(s?.data?.[at.index]);
    const words = [s?.name, nameOf(c, series, at.index), Array.isArray(value) ? value.at(-1) : value];
    // A chart names a series it was given none for by its place, after a zero byte.
    heard.textContent = words.filter((w) => w !== undefined && w !== "" && !String(w).includes("\0")).join(", ");
    c.dispatchAction({ type: "highlight", seriesIndex: at.series, dataIndex: at.index });
    c.dispatchAction({ type: "showTip", seriesIndex: at.series, dataIndex: at.index });
  };
  el.addEventListener("keydown", key);
  el.addEventListener("blur", leave);
  return () => {
    el.removeEventListener("keydown", key);
    el.removeEventListener("blur", leave);
    heard.remove();
  };
}
