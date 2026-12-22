/**
 * Claude's thinking holds only where it was thought. A thinking block goes back signed, and the signature covers what
 * was sent before it: the system prompt, the tools and every earlier message, thinking included. Sent after any of that
 * changed, the newest models refuse the request (a 400), and others bill it unread. A conversation's start does change:
 * a definition is released, a sync finds a column, an old turn is folded, someone learns to be remembered.
 *
 * So each block is kept with a fingerprint of exactly what was sent before it, and before each call those whose
 * fingerprint no longer matches are left out. The fingerprint is taken over what's really being sent, so one left out
 * changes it for the ones after: they go too, and never one from the middle, which Claude refuses as well. What was
 * said, called and found stays: only the thinking goes. A block from before fingerprints has none, so it's left out.
 */
import { createHash } from "node:crypto";
import type { ModelMessage } from "ai";
import { asJsonb } from "./messages";

type Part = {
  type: string;
  text?: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
  image?: unknown;
  providerOptions?: Record<string, unknown>;
};

const hash = (before: string, next: unknown) =>
  createHash("sha256")
    .update(before)
    .update("\n")
    .update(JSON.stringify(next) ?? "")
    .digest("base64url");

/** What every message comes after: the system prompt and the tools, as the model reads them. */
export const startOf = (system: { content: string }[], tools: unknown): string =>
  hash(
    hash(
      "",
      system.map((s) => s.content),
    ),
    tools,
  );

/**
 * A part as the model reads it: no cache points, no marks of ours. A call's input is JSON to it, whatever the order of
 * its keys; a result is text, so its order counts (messages.ts keeps it).
 */
function read(p: Part): unknown[] | null {
  switch (p.type) {
    case "text":
      return p.text ? ["text", p.text] : null;
    case "reasoning": {
      const { opendash: _ours, ...signed } = p.providerOptions ?? {};
      return ["thinking", p.text ?? "", asJsonb(signed)];
    }
    case "tool-call":
      return ["call", p.toolCallId, p.toolName, asJsonb(p.input ?? {})];
    case "tool-result":
      return ["result", p.toolCallId, p.output];
    // The SDK's own notes on a response (its id, its usage): neither sent nor kept.
    case "custom":
      return null;
    default:
      return [p.type, p];
  }
}

const markOf = (p: Part) => (p.providerOptions?.opendash as { after?: unknown } | undefined)?.after;

const partsOf = (content: ModelMessage["content"]): Part[] =>
  typeof content === "string" ? [{ type: "text", text: content }] : (content as Part[]);

/** What the model just produced after `before`, each thinking block with the fingerprint of what came before it. */
export function fingerprinted<P extends object>(content: P[], before: string): P[] {
  let at = hash(before, "assistant");
  return content.map((part) => {
    const p = part as unknown as Part;
    const seen = read(p);
    const marked =
      p.type === "reasoning"
        ? {
            ...p,
            providerOptions: {
              ...p.providerOptions,
              opendash: { ...(p.providerOptions?.opendash as object | undefined), after: at },
            },
          }
        : p;
    if (seen) at = hash(at, seen);
    return marked as unknown as P;
  });
}

/** A part without the copy of the turn's thinking OpenRouter keeps beside each call: it goes when the thinking does. */
function withoutCopy(p: Part): Part {
  const own = p.providerOptions?.openrouter as Record<string, unknown> | undefined;
  if (!own || !("reasoning_details" in own)) return p;
  const { reasoning_details: _copy, ...openrouter } = own;
  return { ...p, providerOptions: { ...p.providerOptions, openrouter } };
}

/**
 * The messages with only the thinking that still holds where it is, how many blocks were left out, and the fingerprint
 * of all of it: what the model's next turn comes after.
 */
export function holding(
  messages: ModelMessage[],
  start: string,
): { messages: ModelMessage[]; left: number; at: string } {
  let at = start;
  let left = 0;
  const kept: ModelMessage[] = [];
  for (const m of messages) {
    const before = at;
    at = hash(at, m.role);
    const content: Part[] = [];
    let dropped = false;
    for (const p of partsOf(m.content)) {
      if (p.type === "reasoning" && markOf(p) !== at) {
        left += 1;
        dropped = true;
        continue;
      }
      const seen = read(p);
      if (seen) at = hash(at, seen);
      content.push(p);
    }
    // A turn that was only thinking has nothing left to say.
    if (dropped && !content.length) at = before;
    else kept.push(dropped ? ({ ...m, content: content.map(withoutCopy) } as ModelMessage) : m);
  }
  return { messages: kept, left, at };
}
