import type { OpenRows, WireResult } from "@opendash/apps/protocol";

/** What's asked of the rows behind a number: a page of them, in an order, with a text in them. */
export interface RowsAsk {
  page: number;
  sort?: string;
  search?: string;
}
/** A page of the rows; and what their measure comes to, when the source could say. */
export interface RowsAnswer {
  result: WireResult;
  searchable: boolean;
  figure?: number | string | null;
}
type Request = { id: string; drill: string; at?: string } & Record<string, unknown>;
export type Answered =
  | { id: string; status: "ok"; result: WireResult; searchable?: true }
  | { id: string; status: "queued"; at: string }
  | { id: string; status: "failed"; error: string }
  | { id: string; status: "busy" };

export const ROWS_PAGE = 50;
/** Looked for this many times, a little later each time: about a minute. */
const TRIES = 40;

/** The requests for a page of a number's rows, and for what its measure comes to over all of them. */
export function rowsRequests(open: OpenRows, ask: RowsAsk): Request[] {
  const base = {
    drill: open.drill,
    filters: open.filters,
    ...(open.every ? { every: true as const } : open.groups ? { groups: open.groups } : { group: open.group }),
    ...(open.measure !== undefined ? { measure: open.measure } : {}),
    ...(open.record !== undefined ? { record: open.record } : {}),
    ...(open.pin ? { pin: open.pin } : {}),
    ...(ask.search?.trim() ? { search: ask.search.trim() } : {}),
  };
  return [
    { id: "rows", ...base, page: ask.page, ...(ask.sort ? { sort: ask.sort } : {}) },
    ...(open.measure !== undefined ? [{ id: "total", ...base, total: true as const }] : []),
  ];
}

/**
 * Asks until each has landed (a queued answer is asked for again with the bucket it's in). The rows failing is a
 * failure; their total not being known isn't: the list says so and stands.
 */
export async function askRows(
  send: (requests: Request[]) => Promise<Answered[]>,
  open: OpenRows,
  ask: RowsAsk,
  over: () => boolean = () => false,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<RowsAnswer | null> {
  let left = rowsRequests(open, ask);
  let rows: { result: WireResult; searchable: boolean } | null = null;
  let figure: number | string | null | undefined;
  for (let tries = 0; tries < TRIES && left.length; tries++) {
    if (tries) await wait(Math.min(2_000, 300 * 1.5 ** (tries - 1)));
    if (over()) return null;
    const answers = await send(left);
    if (over()) return null;
    const again: Request[] = [];
    for (const r of left) {
      const a = answers.find((x) => x.id === r.id);
      if (a?.status === "ok" && r.id === "rows") rows = { result: a.result, searchable: a.searchable === true };
      else if (a?.status === "ok") figure = a.result.columns[0]?.values[0] ?? null;
      else if (a?.status === "failed") {
        if (r.id === "rows") throw new Error(a.error);
      } else again.push(a?.status === "queued" ? { ...r, at: a.at } : r);
    }
    left = again;
  }
  if (!rows) throw new Error("It took too long: try again.");
  return { ...rows, ...(figure === undefined ? {} : { figure }) };
}
