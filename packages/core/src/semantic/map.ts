/**
 * A source's datasets and how they join, for people (Knowledge → Datasets, a dataset's Joins): each dataset with the
 * metrics on it, and each relationship once, from its many side to its one side, whichever dataset declared it. That
 * is the direction the compiler follows (`compile.ts`: n:1 and 1:1 only), so what a dataset reaches along the arrows
 * is what its metrics can be grouped and filtered by. Current versions, proposals and drafts included, as the
 * definitions' own pages show them; never what answers read.
 */
import { sql, type TenantTx } from "@opendash/db";
import type { DefinitionKind, DefinitionStatus } from "./definitions";
import { DatasetSpec, MetricSpec } from "./spec";

export interface DatasetMapNode {
  id: string;
  ref: string;
  label: string;
  grain: string;
  status: DefinitionStatus;
  measures: number;
  metrics: { id: string; name: string; label: string }[];
}

export interface DatasetMapJoin {
  /** The dataset with many rows for each of the other's (for 1:1, the one that declared it), by ref. */
  many: string;
  one: string;
  type: "n:1" | "1:1";
  /** The many side's column → the one side's. */
  on: [string, string][];
}

export interface DatasetMap {
  datasets: DatasetMapNode[];
  joins: DatasetMapJoin[];
}

/** Pure: the map of the definitions given. A relationship to a dataset that isn't among them is left out. */
export function datasetMap(
  datasets: { id: string; status: DefinitionStatus; spec: DatasetSpec }[],
  metrics: { id: string; spec: MetricSpec }[],
): DatasetMap {
  const refs = new Set(datasets.map((d) => d.spec.ref));
  const joins = new Map<string, DatasetMapJoin>();
  for (const { spec } of datasets) {
    for (const r of spec.relationships) {
      if (!refs.has(r.to) || r.to === spec.ref) continue;
      const on = Object.entries(r.on);
      const flipped = on.map(([ours, theirs]) => [theirs, ours] as [string, string]);
      const join: DatasetMapJoin =
        r.type === "1:n"
          ? { many: r.to, one: spec.ref, type: "n:1", on: flipped }
          : { many: spec.ref, one: r.to, type: r.type, on };
      // Declared from both sides, it's one join; a 1:1 has no many side, so its two ends in name order.
      const ends = join.type === "1:1" ? [join.many, join.one].sort().join("=") : `${join.many}>${join.one}`;
      const key = `${ends}:${[...join.on.map(([a, b]) => (join.type === "1:1" ? [a, b].sort().join("=") : `${a}=${b}`))].sort().join(",")}`;
      if (!joins.has(key)) joins.set(key, join);
    }
  }
  return {
    datasets: datasets
      .map(({ id, status, spec }) => ({
        id,
        ref: spec.ref,
        label: spec.label,
        grain: spec.grain,
        status,
        measures: spec.measures.length,
        metrics: metrics
          .filter((m) => m.spec.dataset === spec.ref)
          .map((m) => ({ id: m.id, name: m.spec.name, label: m.spec.label }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      }))
      .sort((a, b) => a.ref.localeCompare(b.ref)),
    joins: [...joins.values()].sort((a, b) => a.many.localeCompare(b.many) || a.one.localeCompare(b.one)),
  };
}

/**
 * The datasets a dataset's metrics can read fields of, besides its own: everything it reaches from many to one, and
 * across 1:1 either way, over any number of joins. Never against a many-to-one join: that would repeat its rows.
 */
export function reachOf(map: DatasetMap, ref: string): string[] {
  const seen = new Set([ref]);
  const queue = [ref];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    for (const j of map.joins) {
      const next = j.many === at ? j.one : j.type === "1:1" && j.one === at ? j.many : null;
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  seen.delete(ref);
  return [...seen].sort();
}

/** A source's map. A definition whose YAML no longer parses is left out, as its own page says what's wrong with it. */
export async function sourceDatasetMap(tx: TenantTx, orgId: string, connectionId: string): Promise<DatasetMap> {
  const rows = await tx.execute<{ id: string; kind: DefinitionKind; status: DefinitionStatus; spec: unknown }>(sql`
    select i.id, i.kind, i.status, v.spec from app.context_item i
    join app.context_item_version v on v.org_id = i.org_id and v.item_id = i.id and v.version = i.current_version
    where i.org_id = ${orgId} and i.connection_id = ${connectionId} and i.deleted_at is null
      and i.status <> 'deprecated' and i.kind in ('dataset', 'metric')
    order by i.kind, i.slug`);
  const datasets = rows.flatMap((r) => {
    const spec = r.kind === "dataset" ? DatasetSpec.safeParse(r.spec) : null;
    return spec?.success ? [{ id: r.id, status: r.status, spec: spec.data }] : [];
  });
  const metrics = rows.flatMap((r) => {
    const spec = r.kind === "metric" ? MetricSpec.safeParse(r.spec) : null;
    return spec?.success ? [{ id: r.id, spec: spec.data }] : [];
  });
  return datasetMap(datasets, metrics);
}
