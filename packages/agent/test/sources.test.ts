// A source kept apart (sample data beside real ones) is said to be there, with what to do: never that there's none.
import { describe, expect, it } from "vitest";
import { apartForPrompt, type SourceRegistry, unknownSource } from "../src/tools/sources";

const sources = {
  main: { name: "Warehouse" },
  others: [{ id: "1", name: "billing", dialect: "postgres" }],
  apart: { names: ["Demo company"], sample: true },
  pick: async () => null,
} as never as SourceRegistry;

describe("a source this conversation can't read", () => {
  it("is named as connected and why it's kept apart, and a name nobody has isn't", () => {
    expect(unknownSource("demo company", sources).value.error).toMatch(/"Demo company" is connected.*sample data/);
    expect(unknownSource("demo company", sources).value.error).toMatch(/new question/);
    expect(unknownSource("crm", sources).value.error).toBe(
      'There\'s no source called "crm" here. Sources: Warehouse, billing.',
    );
  });

  it("has a line in the prompt, and none when nothing is kept apart", () => {
    expect(apartForPrompt(sources.apart)).toMatch(/^Also connected, but not readable here: Demo company \(sample data/);
    expect(apartForPrompt({ names: [], sample: true })).toBe("");
  });
});
