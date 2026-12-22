import type { CoverageTable, TableCoverage } from "@opendash/core";

/**
 * The coverage map's tiles: a source's most useful tables, each sized in three steps by how much the team's queries
 * read it (by its rows when there's no query history), in the order the source ranks them. Past sixty the rest are
 * counted, by what covers them. Pure.
 */
export const TILES_MAX = 60;

export type TileSize = "lg" | "md" | "sm";

export interface CoverageTile {
  table: CoverageTable;
  size: TileSize;
}

export interface CoverageTiles {
  tiles: CoverageTile[];
  /** What tiles are sized by, or null when nothing says (no history, no row counts): all one size. */
  sizedBy: "queries" | "rows" | null;
  /** The tables not drawn. */
  rest: { total: number; verified: number; draft: number };
  /** Of every table, drawn or not. */
  counts: { verified: number; draft: number; none: number };
  key: { covered: number; total: number };
}

export function coverageTiles(coverage: TableCoverage): CoverageTiles {
  const shown = coverage.tables.slice(0, TILES_MAX);
  const rest = coverage.tables.slice(TILES_MAX);
  const sizedBy = coverage.history ? "queries" : shown.some((t) => (t.rows ?? 0) > 0) ? "rows" : null;
  const weight = (t: CoverageTable) => (sizedBy === "queries" ? t.queries : sizedBy === "rows" ? (t.rows ?? 0) : 0);
  const most = Math.max(0, ...shown.map(weight));
  const count = (tables: CoverageTable[], state: CoverageTable["state"]) =>
    tables.filter((t) => t.state === state).length;
  const key = coverage.tables.filter((t) => t.key);
  return {
    tiles: shown.map((table) => {
      const share = most > 0 ? weight(table) / most : 0;
      return { table, size: share >= 0.5 ? "lg" : share >= 0.15 ? "md" : "sm" };
    }),
    sizedBy,
    rest: { total: rest.length, verified: count(rest, "verified"), draft: count(rest, "draft") },
    counts: {
      verified: count(coverage.tables, "verified"),
      draft: count(coverage.tables, "draft"),
      none: count(coverage.tables, "none"),
    },
    key: { covered: count(key, "verified"), total: key.length },
  };
}
