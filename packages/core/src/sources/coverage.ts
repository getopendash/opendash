/**
 * Coverage: which of a source's tables the semantic layer reaches, for the map on its page. A table is covered
 * when a verified dataset reads it, by the rule the readiness score counts with (`readiness.ts`: the tables a released
 * version's SQL names, as its last test found them); a dataset still proposed or in draft covers it only as a draft.
 * The tables come most useful first, and the key ones are the readiness score's.
 */
import { sql, type TenantTx } from "@opendash/db";
import { type LearningTable, learningChoice } from "./learning";
import { keyTables } from "./readiness";

/** `verified`: a verified dataset reads it. `draft`: only datasets waiting for approval do. */
export type CoverageState = "verified" | "draft" | "none";

export interface CoverageTable {
  id: string;
  /** schema.table */
  name: string;
  kind: "table" | "view";
  rows: number | null;
  /** How many of the team's queries read it (query history). */
  queries: number;
  learned: boolean;
  /** One of the tables the readiness score counts. */
  key: boolean;
  state: CoverageState;
  /** The datasets that read it, verified ones first. */
  datasets: { id: string; ref: string; label: string; verified: boolean }[];
}

export interface TableCoverage {
  /** Most useful first, as the choose screen ranks them. */
  tables: CoverageTable[];
  /** Whether usage comes from the team's own queries (else there's none to size by). */
  history: boolean;
  /** Verified datasets not tested since they changed: the tables they read aren't known until a sync. */
  unmeasured: number;
}

/** A source's tables with what covers each. `ranked` is its `learningChoice` tables, when the caller has them. */
export async function tableCoverage(
  tx: TenantTx,
  orgId: string,
  connectionId: string,
  ranked?: LearningTable[],
): Promise<TableCoverage> {
  const tables = ranked ?? (await learningChoice(tx, orgId, connectionId))?.tables ?? [];
  const key = keyTables(tables);
  const keyNames = new Set(key.tables.map((t) => t.name));
  const ids = await tx.execute<{ id: string; fq_name: string }>(sql`
    select id, fq_name from app.catalog_object
    where org_id = ${orgId} and connection_id = ${connectionId} and kind in ('table', 'view') and removed_at is null`);
  const idOf = new Map(ids.map((r) => [r.fq_name, r.id]));
  const datasets = await tx.execute<{
    id: string;
    ref: string;
    label: string;
    released: boolean;
    released_tables: string[] | null;
    current_tables: string[] | null;
  }>(sql`
    select i.id, i.slug as ref, i.title as label, i.released_version is not null as released,
      r.derived->'tables' as released_tables, c.derived->'tables' as current_tables
    from app.context_item i
    join app.context_item_version c on c.org_id = i.org_id and c.item_id = i.id and c.version = i.current_version
    left join app.context_item_version r on r.org_id = i.org_id and r.item_id = i.id and r.version = i.released_version
    where i.org_id = ${orgId} and i.connection_id = ${connectionId} and i.deleted_at is null
      and i.status <> 'deprecated' and i.kind = 'dataset'
    order by lower(i.title)`);
  const readers = new Map<string, CoverageTable["datasets"]>();
  const read = (table: string, d: CoverageTable["datasets"][number]) => {
    const name = table.toLowerCase();
    const list = readers.get(name) ?? [];
    const at = list.findIndex((x) => x.id === d.id);
    // A dataset whose released version reads the table covers it, whatever its draft reads.
    if (at === -1) list.push(d);
    else if (d.verified) list[at] = d;
    readers.set(name, list);
  };
  for (const d of datasets) {
    const item = { id: d.id, ref: d.ref, label: d.label };
    for (const t of d.released_tables ?? []) read(t, { ...item, verified: true });
    for (const t of d.current_tables ?? []) read(t, { ...item, verified: false });
  }
  return {
    tables: tables.flatMap((t) => {
      const id = idOf.get(t.name);
      if (!id) return [];
      const by = [...(readers.get(t.name.toLowerCase()) ?? [])].sort(
        (a, b) => Number(b.verified) - Number(a.verified) || a.label.localeCompare(b.label),
      );
      return [
        {
          id,
          name: t.name,
          kind: t.kind,
          rows: t.rows,
          queries: t.queries,
          learned: t.learned,
          key: keyNames.has(t.name),
          state: by.some((d) => d.verified) ? "verified" : by.length ? "draft" : "none",
          datasets: by,
        } satisfies CoverageTable,
      ];
    }),
    history: key.history,
    unmeasured: datasets.filter((d) => d.released && !d.released_tables).length,
  };
}
