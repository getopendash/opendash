// The channels a routine's picker offers: every one OpenDash's bot is in, however many channels the workspace has
// (read from users.conversations), and the first of the rest to say "invite it first"; Slack Connect channels never.
import { describe, expect, it } from "vitest";
import { listSlackChannels } from "../src/slack/api";

type Row = { id: string; name: string; is_member?: boolean; is_private?: boolean; is_ext_shared?: boolean };

/** A fake Slack Web API: each method pages its rows 200 at a time, its cursor the next row's index. */
function fakeSlack(lists: Record<string, Row[]>) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const method = String(url).split("/api/")[1] as string;
    calls.push(method);
    const rows = lists[method];
    if (!rows) return new Response(JSON.stringify({ ok: false, error: "unknown_method" }));
    const args = new URLSearchParams(String(init?.body ?? ""));
    const from = Number(args.get("cursor") ?? 0);
    const to = from + Number(args.get("limit"));
    const next = to < rows.length ? String(to) : "";
    return new Response(
      JSON.stringify({ ok: true, channels: rows.slice(from, to), response_metadata: { next_cursor: next } }),
    );
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const others = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: `C0STORE${String(i).padStart(4, "0")}`, name: `store-${i}` }));

describe("listSlackChannels", () => {
  it("has every channel the bot is in, even past the first thousand of a big workspace", async () => {
    // The bot was just invited to #zz-revenue: alphabetically last, far past what conversations.list is read for.
    const revenue = { id: "C0REVENUE1", name: "zz-revenue", is_member: true };
    const board = { id: "C0BOARD001", name: "board", is_private: true };
    const partner = { id: "C0PARTNER1", name: "partner-acme", is_ext_shared: true };
    const { fetchImpl, calls } = fakeSlack({
      "users.conversations": [revenue, board, partner],
      "conversations.list": [...others(1_500), { ...board, is_member: true }, revenue],
    });
    const { channels, more } = await listSlackChannels("xoxb-test", fetchImpl);
    expect(more).toBe(true);
    expect(channels.slice(0, 2)).toEqual([
      { id: "C0BOARD001", name: "board", private: true, member: true },
      { id: "C0REVENUE1", name: "zz-revenue", private: false, member: true },
    ]);
    expect(channels.find((c) => c.id === "C0PARTNER1")).toBeUndefined();
    expect(channels.filter((c) => !c.member)).toHaveLength(1_000);
    expect(new Set(channels.map((c) => c.id)).size).toBe(channels.length);
    expect(calls.filter((m) => m === "conversations.list")).toHaveLength(5);
  });

  it("reads a small workspace in one page of each, nothing more to say", async () => {
    const { fetchImpl } = fakeSlack({
      "users.conversations": [{ id: "C0GROWTH01", name: "growth" }],
      "conversations.list": [{ id: "C0GROWTH01", name: "growth", is_member: true }, ...others(3)],
    });
    const { channels, more } = await listSlackChannels("xoxb-test", fetchImpl);
    expect(more).toBe(false);
    expect(channels.map((c) => [c.name, c.member])).toEqual([
      ["growth", true],
      ["store-0", false],
      ["store-1", false],
      ["store-2", false],
    ]);
  });
});
