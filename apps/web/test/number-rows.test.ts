// The rows behind a number are asked with their total beside them, until both have landed.
import type { OpenRows } from "@opendash/apps/protocol";
import { describe, expect, it } from "vitest";
import { type Answered, askRows, rowsRequests } from "../lib/number-rows";

const open: OpenRows = {
  drill: "q_month",
  filters: { f_plan: ["Growth"] },
  group: { issued_at_month: "2026-09-01" },
  label: "Paid, Sep 2026",
  measure: "paid",
  value: 10,
};
const result = (values: (string | number)[], name = "id") =>
  ({ columns: [{ name, kind: "number", values }], rowCount: values.length, total: values.length }) as never;
const now = async () => {};

describe("the rows behind a number", () => {
  it("are asked sorted and searched, and their total searched the same", () => {
    const [rows, total] = rowsRequests(open, { page: 2, sort: "-paid_usd", search: " north " });
    expect(rows).toMatchObject({ drill: "q_month", measure: "paid", page: 2, sort: "-paid_usd", search: "north" });
    expect(total).toMatchObject({ drill: "q_month", measure: "paid", search: "north", total: true });
    expect(total).not.toHaveProperty("sort");
    expect(total).not.toHaveProperty("page");
  });

  it("land with their total, each asked again only while it's still to come", async () => {
    const asked: string[][] = [];
    const answers: Answered[][] = [
      [
        { id: "rows", status: "ok", result: result([1, 2]), searchable: true },
        { id: "total", status: "queued", at: "bucket" },
      ],
      [{ id: "total", status: "ok", result: result([10], "figure") }],
    ];
    const got = await askRows(
      async (requests) => {
        asked.push(requests.map((r) => `${r.id}${r.at ? `@${r.at}` : ""}`));
        return answers.shift() ?? [];
      },
      open,
      { page: 0 },
      undefined,
      now,
    );
    expect(asked).toEqual([["rows", "total"], ["total@bucket"]]);
    expect(got).toMatchObject({ searchable: true, figure: 10 });
  });

  it("stand without a total that can't be read, and fail when they themselves can't", async () => {
    const failed = (id: string): Answered => ({ id, status: "failed", error: "No." });
    const rows: Answered = { id: "rows", status: "ok", result: result([1]) };
    const got = await askRows(async () => [rows, failed("total")], open, { page: 0 }, undefined, now);
    expect(got).toMatchObject({ searchable: false });
    expect(got).not.toHaveProperty("figure");
    await expect(askRows(async () => [failed("rows")], open, { page: 0 }, undefined, now)).rejects.toThrow("No.");
  });
});
