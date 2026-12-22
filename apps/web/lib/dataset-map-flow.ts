import { type DatasetMap, reachOf } from "@opendash/core";
import { type Flow, flowBuilder, flowNodes, place } from "./flow";

/**
 * A source's datasets as a diagram: a box per dataset and an arrow per join, from the dataset with many rows to the
 * one with one, which is the way the compiler follows them. So a dataset's metrics can be grouped by the fields of
 * everything its arrows lead to, and hovering it lights exactly those. Around one dataset (`focus`), only what joins
 * it and what it reaches. A dataset that joins nothing isn't drawn: `alone` names them. Pure.
 *
 * An arrow says its kind (n:1), and the column it joins on once it's lit: many arrows meet at a dataset every other
 * one joins (accounts), and their columns over each other read as none. A small map has room for both.
 */
const COLUMNS_AT_REST = 4;

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const list = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");

export function layoutDatasetMap(map: DatasetMap, focus?: string): Flow & { alone: string[] } {
  const byRef = new Map(map.datasets.map((d) => [d.ref, d]));
  const joined = new Set(map.joins.flatMap((j) => [j.many, j.one]));
  let shown = joined;
  if (focus) {
    const beside = map.joins.flatMap((j) => (j.many === focus ? [j.one] : j.one === focus ? [j.many] : []));
    shown = new Set([focus, ...beside, ...reachOf(map, focus)]);
  }
  const { nodes, edges, put, link } = flowBuilder();
  const reach: Record<string, string[]> = {};
  for (const d of map.datasets) {
    if (!shown.has(d.ref)) continue;
    const reaches = reachOf(map, d.ref);
    reach[d.id] = reaches.flatMap((ref) => (shown.has(ref) ? [byRef.get(ref)?.id ?? ""] : [])).filter(Boolean);
    const labels = reaches.map((ref) => byRef.get(ref)?.label ?? ref);
    const metrics = d.metrics.length
      ? `${count(d.metrics.length, "metric")}: ${list(d.metrics.map((m) => m.label))}.`
      : "No metrics on it yet.";
    put(d.id, {
      kind: "dataset",
      label: d.status === "verified" ? "Dataset" : `Dataset · ${d.status.replace("_", " ")}`,
      title: d.label,
      sub: `${count(d.metrics.length, "metric")} · ${count(d.measures, "measure")}`,
      full: `${d.label} (${d.ref})`,
      detail: `${metrics} ${
        labels.length
          ? `They can be grouped by its own fields and those of ${list(labels)}.`
          : "They can be grouped by its own fields only: it joins nothing many-to-one."
      }`,
      href: `/knowledge/datasets/${d.id}`,
      tone: d.ref === focus ? "term" : d.status === "verified" ? "plain" : "draft",
    });
  }
  const drawn = map.joins.filter((j) => shown.has(j.many) && shown.has(j.one));
  for (const j of drawn) {
    const many = byRef.get(j.many)?.id;
    const one = byRef.get(j.one)?.id;
    if (!many || !one) continue;
    const columns = j.on.map(([ours, theirs]) => (ours === theirs ? ours : `${ours} = ${theirs}`)).join(", ");
    const full = `${columns} · ${j.type}`;
    const [column] = j.on.length === 1 ? (j.on[0] as [string, string]) : [null];
    const short = column && column.length <= 14 ? `${column} · ${j.type}` : j.type;
    link(many, one, drawn.length <= COLUMNS_AT_REST ? short : j.type, false, {
      lit: full.length <= 40 ? full : short,
      // A 1:1 is read both ways: no head.
      arrow: j.type === "n:1",
    });
  }
  return {
    nodes: flowNodes(nodes, place(nodes, edges)),
    edges,
    reach,
    alone: focus ? [] : map.datasets.filter((d) => !joined.has(d.ref)).map((d) => d.label),
  };
}
