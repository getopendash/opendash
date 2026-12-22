// Which of Claude's thinking still holds where it is: each block is kept with a fingerprint of what came before it, and
// left out once that reads differently, with every block after it. And a message made as the ledger gives it back.
import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { asJsonb, asRecorded } from "../src/harness/messages";
import { fingerprinted, holding, startOf } from "../src/harness/thinking";

const START = startOf([{ content: "You are the analyst." }], [{ name: "sql_query", description: "Runs a query." }]);
const user = (text: string): ModelMessage => ({ role: "user", content: text });
const result = (value: unknown): ModelMessage => ({
  role: "tool",
  content: [{ type: "tool-result", toolCallId: "c", toolName: "t", output: { type: "json", value: value as never } }],
});

/** A conversation as it grew: each turn the model took, its thinking marked with what was sent before it. */
function grown(...rest: (ModelMessage | string)[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const m of rest) {
    if (typeof m !== "string") {
      out.push(m);
      continue;
    }
    const content = [
      { type: "reasoning" as const, text: m, providerOptions: { anthropic: { signature: `signed ${m}` } } },
      { type: "text" as const, text: `Said ${m}.` },
    ];
    out.push({ role: "assistant", content: fingerprinted(content, holding(out, START).at) });
  }
  return out;
}
const thoughts = (messages: ModelMessage[]) =>
  messages.flatMap((m) =>
    m.role === "assistant" && typeof m.content !== "string"
      ? m.content.flatMap((p) => (p.type === "reasoning" ? [p.text] : []))
      : [],
  );

describe("Claude's thinking", () => {
  const talk = grown(user("One?"), "a", user("Two?"), "b", user("Three?"), "c");

  it("stays while everything before it reads the same, cache points and marks of ours aside", () => {
    const held = holding(talk, START);
    expect(held).toMatchObject({ left: 0, messages: talk });
    const marked = talk.map((m) => ({ ...m, providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } }));
    expect(holding(marked as ModelMessage[], START).left).toBe(0);
    // Written as text, or as its one part: the same to the model.
    const parts = [{ role: "user", content: [{ type: "text", text: "One?" }] } as ModelMessage, ...talk.slice(1)];
    expect(holding(parts, START).left).toBe(0);
  });

  it("goes whole: the copy OpenRouter keeps beside a call goes with it, and stays while it holds", () => {
    const details = {
      openrouter: { reasoning_details: [{ type: "reasoning.text", signature: "signed z" }], usage: 1 },
    };
    const turn = [
      { type: "reasoning" as const, text: "z", providerOptions: details },
      { type: "tool-call" as const, toolCallId: "c", toolName: "t", input: {}, providerOptions: details },
    ];
    const said = { role: "assistant", content: fingerprinted(turn, holding([user("One?")], START).at) } as ModelMessage;
    expect(JSON.stringify(holding([user("One?"), said], START).messages)).toContain("signed z");
    const held = holding([user("Another?"), said], START);
    expect(held.left).toBe(1);
    expect(JSON.stringify(held.messages)).not.toContain("signed z");
    expect(JSON.stringify(held.messages)).toContain('"usage":1');
  });

  it("goes from where something changed on, never from the middle, and what was said stays", () => {
    const changed = talk.map((m, i) => (i === 2 ? user("Two, but different?") : m));
    const held = holding(changed, START);
    expect(thoughts(held.messages)).toEqual(["a"]);
    expect(held.left).toBe(2);
    expect(JSON.stringify(held.messages)).toContain("Said b.");
    // The system prompt or a tool changed: all of it.
    expect(thoughts(holding(talk, startOf([{ content: "You are someone else." }], [])).messages)).toEqual([]);
    // What's thought next comes after what was sent, so it holds the next time.
    const next = { role: "assistant" as const, content: fingerprinted([{ type: "reasoning", text: "d" }], held.at) };
    expect(thoughts(holding([...changed, next as ModelMessage], START).messages)).toEqual(["a", "d"]);
  });

  it("goes when an earlier block before it is gone, or when nothing says what it came after", () => {
    const without = talk.map((m, i) =>
      i === 3 && m.role === "assistant" && typeof m.content !== "string"
        ? { ...m, content: m.content.filter((p) => p.type !== "reasoning") }
        : m,
    );
    expect(thoughts(holding(without as ModelMessage[], START).messages)).toEqual(["a"]);
    const old: ModelMessage = {
      role: "assistant",
      content: [{ type: "reasoning", text: "old", providerOptions: { anthropic: { signature: "s" } } }],
    };
    // A turn that was only that has nothing left to say.
    expect(holding([user("One?"), old, user("Two?")], START).messages).toEqual([user("One?"), user("Two?")]);
  });

  it("goes when a result it read is given another order: the model reads a result as text", () => {
    const read = grown(user("One?"), result({ title: "MRR", rows: 3 }), "a");
    const again = [read[0], result({ rows: 3, title: "MRR" }), read[2]] as ModelMessage[];
    expect(thoughts(holding(read, START).messages)).toEqual(["a"]);
    expect(thoughts(holding(again, START).messages)).toEqual([]);
  });
});

describe("a value as the ledger gives it back", () => {
  it("is a message without the SDK's own notes on it, which would count toward the window here and not there", () => {
    const text = { type: "text", text: "Said." };
    const live = { role: "assistant", content: [{ type: "custom", kind: "anthropic.message_start" }, text] };
    expect(asRecorded([live as unknown as ModelMessage], new Map())).toEqual([{ role: "assistant", content: [text] }]);
  });

  it("has its keys in jsonb's order at every depth, the shorter first, then byte by byte", () => {
    const value = { title: "x", b: 1, a: [{ zeta: 1, eta: 2 }], é: 1, zz: null, gone: undefined, text: "a\u0000b" };
    expect(JSON.stringify(asJsonb(value))).toBe(
      '{"a":[{"eta":2,"zeta":1}],"b":1,"zz":null,"é":1,"text":"ab","title":"x"}',
    );
  });
});
