/**
 * The messages each model call is sent, made the same within a pass as on a rebuild from the ledger: a conversation
 * that reads differently the next time it's sent is paid for again in full, and Claude refuses thinking that came after
 * what changed (thinking.ts). Two things would differ. The SDK answers a call that never ran (its input didn't parse,
 * or its response was cut off at its output limit) with its own error text, where the ledger records ours, which says
 * what to do. And the ledger keeps a message as jsonb, which has an order of its own for an object's keys: a result the
 * model read as {"title", "alias"} would come back as {"alias", "title"}. So before each step, what the last one added
 * is put as the ledger has it.
 */
import type { ModelMessage } from "ai";

type Part = { type: string; toolCallId?: string; input?: unknown; output?: unknown };

const bytes = new TextEncoder();

/** Two keys in jsonb's order: the shorter first, then byte by byte. */
function byKey(a: string, b: string): number {
  const x = bytes.encode(a);
  const y = bytes.encode(b);
  if (x.length !== y.length) return x.length - y.length;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  return 0;
}

/** A value as it comes back from a jsonb column: its keys in that order, nothing undefined, no U+0000 in its text. */
export function asJsonb(value: unknown): unknown {
  const plain = JSON.stringify(value);
  if (plain === undefined) return value;
  const sorted = (v: unknown): unknown => {
    if (typeof v === "string") return v.replaceAll("\u0000", "");
    if (Array.isArray(v)) return v.map(sorted);
    if (v === null || typeof v !== "object") return v;
    // Keys that read as whole numbers come first in any object, here as when the ledger's is parsed.
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => byKey(a, b))
        .map(([k, x]) => [k, sorted(x)]),
    );
  };
  return sorted(JSON.parse(plain));
}

/**
 * The messages as the ledger has them: each call that never ran answered as recorded, every value in its order, without
 * the SDK's own notes on a response (its id, its usage), which would count toward the window here and not there.
 */
export function asRecorded(messages: ModelMessage[], recorded: ReadonlyMap<string, string>): ModelMessage[] {
  return messages.map((m) => {
    if ((m.role !== "tool" && m.role !== "assistant") || typeof m.content === "string") return m;
    const parts = (m.content as Part[]).filter((p) => p.type !== "custom");
    const content = parts.map((p) => {
      if (p.type === "tool-call") return { ...p, input: asJsonb(p.input ?? {}) };
      if (p.type !== "tool-result") return p;
      const said = p.toolCallId ? recorded.get(p.toolCallId) : undefined;
      return { ...p, output: said === undefined ? asJsonb(p.output) : { type: "error-text", value: said } };
    });
    return { ...m, content } as ModelMessage;
  });
}
