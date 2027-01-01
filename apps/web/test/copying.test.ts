// What an App's copy puts on the clipboard, and what the person is told of it.
import { describe, expect, it } from "vitest";
import { copyable } from "../lib/copying";

describe("a copy from an App", () => {
  it("says a short text whole", () => {
    expect(copyable("INV-006894")).toEqual({ text: "INV-006894", said: "“INV-006894”" });
  });

  it("says there's more than can be seen", () => {
    const note = `Hello,\r\n\r\n${"Our records show this invoice is still unpaid. ".repeat(3)}`;
    const { text, said } = copyable(note);
    expect(text).not.toContain("\r");
    expect(said).toMatch(/^“Hello, Our records .{40,}…” \(3 lines, 1\d\d characters\)$/);
  });

  it("leaves out characters nobody can see, and keeps tabs and line breaks", () => {
    expect(copyable("a\tb\u001b[2J\u0000\nc\u202e").text).toBe("a\tb[2J\nc");
  });

  it("has nothing to copy when that's all there was", () => {
    expect(copyable("\u0000\u001b").text).toBe("");
  });
});
