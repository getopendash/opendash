import type { CoverageTable, TableCoverage } from "@opendash/core";
import { describe, expect, it } from "vitest";
import { coverageTiles, TILES_MAX } from "../lib/coverage-tiles";

const table = (name: string, over: Partial<CoverageTable> = {}): CoverageTable => ({
  id: name,
  name: `public.${name}`,
  kind: "table",
  rows: 100,
  queries: 0,
  learned: true,
  key: false,
  state: "none",
  datasets: [],
  ...over,
});
const coverage = (tables: CoverageTable[], history = true): TableCoverage => ({ tables, history, unmeasured: 0 });

describe("the coverage map's tiles", () => {
  it("sizes tables by how much the team's queries read them, in three steps", () => {
    const { tiles, sizedBy } = coverageTiles(
      coverage([
        table("users", { queries: 90, key: true }),
        table("subscriptions", { queries: 40, key: true, state: "verified" }),
        table("plans", { queries: 20 }),
        table("audit_log", { queries: 1 }),
      ]),
    );
    expect(sizedBy).toBe("queries");
    expect(tiles.map((t) => [t.table.id, t.size])).toEqual([
      ["users", "lg"],
      ["subscriptions", "md"],
      ["plans", "md"],
      ["audit_log", "sm"],
    ]);
  });

  it("counts what covers the tables, and the key ones the readiness score counts", () => {
    const { counts, key } = coverageTiles(
      coverage([
        table("users", { queries: 90, key: true }),
        table("subscriptions", { queries: 40, key: true, state: "verified" }),
        table("plans", { state: "draft" }),
      ]),
    );
    expect(counts).toEqual({ verified: 1, draft: 1, none: 1 });
    expect(key).toEqual({ covered: 1, total: 2 });
  });

  it("sizes by rows without a query history, and by nothing when there are no rows either", () => {
    const byRows = coverageTiles(coverage([table("big", { rows: 1_000 }), table("small", { rows: 10 })], false));
    expect(byRows.sizedBy).toBe("rows");
    expect(byRows.tiles.map((t) => t.size)).toEqual(["lg", "sm"]);
    const flat = coverageTiles(coverage([table("a", { rows: null }), table("b", { rows: null })], false));
    expect(flat.sizedBy).toBeNull();
    expect(flat.tiles.map((t) => t.size)).toEqual(["sm", "sm"]);
  });

  it("draws the first sixty and counts the rest by what covers them", () => {
    const many = Array.from({ length: TILES_MAX + 5 }, (_, i) =>
      table(`t${i}`, { queries: 100 - i, state: i >= TILES_MAX ? (i % 2 ? "verified" : "draft") : "none" }),
    );
    const { tiles, rest, counts } = coverageTiles(coverage(many));
    expect(tiles).toHaveLength(TILES_MAX);
    expect(rest).toEqual({ total: 5, verified: 2, draft: 3 });
    expect(counts.none).toBe(TILES_MAX);
  });
});
