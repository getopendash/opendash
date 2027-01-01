// What a hidden copy of an App may ask for while it's only being measured: reads, whatever the App's code sends.
import { DASHBOARD_TOOLS } from "@opendash/apps/protocol";
import { describe, expect, it } from "vitest";
import { readOnly } from "../lib/frame-calls";

const revision = "r1";

describe("a call from a copy that only measures", () => {
  it("never writes a record: a note or a status is refused, reading them isn't", () => {
    const read = { name: DASHBOARD_TOOLS.work, arguments: { revision, section: "s_queue", keys: ["1"] } };
    expect(readOnly(read)).toEqual(read);
    expect(
      readOnly({ ...read, arguments: { ...read.arguments, set: { key: "1", field: "note", value: "x" } } }),
    ).toBeNull();
    // Falsy on purpose: still a write, never let through.
    expect(readOnly({ ...read, arguments: { ...read.arguments, set: null } })).toBeNull();
  });

  it("reads a summary, and never has one written, again or from another angle", () => {
    expect(
      readOnly({
        name: DASHBOARD_TOOLS.summary,
        arguments: { revision, section: "s_words", filters: { f_plan: "a" }, write: true, again: true, angle: "fresh" },
      }),
    ).toEqual({ name: DASHBOARD_TOOLS.summary, arguments: { revision, section: "s_words", filters: { f_plan: "a" } } });
  });

  it("asks its queries, and never has a failed one run again", () => {
    expect(
      readOnly({ name: DASHBOARD_TOOLS.query, arguments: { revision, requests: [{ id: "a" }], retry: true } }),
    ).toEqual({ name: DASHBOARD_TOOLS.query, arguments: { revision, requests: [{ id: "a" }] } });
  });

  it("never puts anything on the clipboard", () => {
    expect(readOnly({ name: DASHBOARD_TOOLS.copy, arguments: { text: "x" } })).toBeNull();
  });
});
