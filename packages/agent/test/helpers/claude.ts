// A stand-in for Claude's API, behind the real provider: it streams a script, signs its thinking over what came before
// it, and refuses thinking sent back after any of that changed, as the API documents its prefix check. What's compared
// is parsed JSON without cache points; the first block sent may be any, each after it must follow the one it was
// thought after.
import { createHash } from "node:crypto";
import { catalogModel } from "@opendash/core";
import { callOptions, languageModel } from "../../src/providers/build";

interface Block {
  type: string;
  signature?: string;
  [key: string]: unknown;
}
export interface Sent {
  system: Block[];
  tools: Record<string, unknown>[];
  messages: { role: string; content: Block[] }[];
}
export type Reply = { think?: string; say?: string; call?: [tool: string, input: unknown] };

/** The request as its cache reads it: no cache points, every key in the order it was sent. */
const bare = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value, (key, v) => (key === "cache_control" ? undefined : v))) as T;

/** Parsed JSON compared whatever the order of its keys. */
const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, sorted(x)]),
        )
      : v;
const digest = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(sorted(v)))
    .digest("hex")
    .slice(0, 24);

/** What a block at (message, part) comes after, without the thinking in it; and the thinking right before it. */
function before(sent: Sent, message: number, part: number) {
  const past = sent.messages.flatMap((m, i) =>
    i > message ? [] : [{ role: m.role, content: i === message ? m.content.slice(0, part) : m.content }],
  );
  const thought = past.flatMap((m) => m.content.filter((b) => b.type === "thinking"));
  const rest = past.map((m) => ({ role: m.role, content: m.content.filter((b) => b.type !== "thinking") }));
  // Turns with nothing left are no turns.
  const said = rest.filter((m) => m.content.length);
  return { prefix: digest([sent.system, sent.tools, said]), previous: thought.at(-1)?.signature ?? "none" };
}
const sign = (at: { prefix: string; previous: string }) => `${at.prefix}.${digest(at.previous)}`;

/** The first thinking block that doesn't hold where it is, as the API names it; or null. */
export function refused(sent: Sent): string | null {
  let first = true;
  for (const [i, m] of sent.messages.entries()) {
    for (const [k, b] of m.content.entries()) {
      if (b.type !== "thinking") continue;
      const at = before(sent, i, k);
      const [prefix, previous] = (b.signature ?? "").split(".");
      if (prefix !== at.prefix || (!first && previous !== digest(at.previous))) return `messages.${i}.content.${k}`;
      first = false;
    }
  }
  return null;
}

const event = (type: string, data: Record<string, unknown>) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

let seq = 0;
function streamed(sent: Sent, reply: Reply, late: boolean): string {
  const out = [
    event("message_start", {
      message: {
        id: `msg_${++seq}`,
        type: "message",
        role: "assistant",
        model: "claude",
        content: [],
        stop_reason: null,
        usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }),
  ];
  let index = 0;
  const block = (start: Block, deltas: Record<string, unknown>[]) => {
    out.push(
      event("content_block_start", { index, content_block: start }),
      ...deltas.map((delta) => event("content_block_delta", { index, delta })),
      event("content_block_stop", { index }),
    );
    index += 1;
  };
  if (reply.think !== undefined) {
    // The turn being written comes after everything sent.
    const at = before(
      { ...sent, messages: [...sent.messages, { role: "assistant", content: [] }] },
      sent.messages.length,
      0,
    );
    // The 5.6 models say nothing while they think but empty deltas, then all of the summary at once, or none of it.
    const empty = { type: "thinking_delta", thinking: "" };
    block({ type: "thinking", thinking: "", signature: "" }, [
      ...(late ? [empty, empty] : []),
      ...(reply.think ? [{ type: "thinking_delta", thinking: reply.think }] : []),
      { type: "signature_delta", signature: sign(at) },
    ]);
  }
  if (reply.say) block({ type: "text", text: "" }, [{ type: "text_delta", text: reply.say }]);
  if (reply.call) {
    block({ type: "tool_use", id: `toolu_${++seq}`, name: reply.call[0], input: {} }, [
      { type: "input_json_delta", partial_json: JSON.stringify(reply.call[1]) },
    ]);
  }
  out.push(
    event("message_delta", {
      delta: { stop_reason: reply.call ? "tool_use" : "end_turn", stop_sequence: null },
      usage: { output_tokens: 20 },
    }),
    event("message_stop", {}),
  );
  return out.join("");
}

/** A Claude that answers from `script`, one reply a call, and what it was sent. */
export function claude(modelId: string, script: (Reply | ((sent: Sent) => Reply))[]) {
  const sent: Sent[] = [];
  const refusals: string[] = [];
  const fetch = (async (_input: unknown, init?: RequestInit) => {
    const body = bare(JSON.parse(String(init?.body))) as Sent;
    const wrong = refused(body);
    if (wrong) {
      refusals.push(wrong);
      const message = `${wrong}: Invalid \`signature\` in \`thinking\` block. The block is bound to a different conversation.`;
      return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    const next = script[sent.length];
    sent.push(body);
    if (!next) throw new Error("The script ran out of replies.");
    return new Response(streamed(body, typeof next === "function" ? next(body) : next, modelId.endsWith("-5-6")), {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof globalThis.fetch;
  const listed = catalogModel(modelId);
  if (!listed) throw new Error(`${modelId} isn't in the catalog.`);
  const endpoint = { route: "anthropic", credentials: { apiKey: "sk-test-0123456789abcdefghijWXYZ" } } as const;
  return {
    sent,
    refusals,
    model: languageModel(endpoint, "anthropic", modelId, fetch),
    options: callOptions("anthropic", listed, "high"),
  };
}
