import type { TopicGraph } from "@opendash/core";
import { type FlowEdge, type FlowNode, flowBuilder, flowNodes, place } from "./flow";

export { NODE_W } from "./flow";

/**
 * A topic's diagram for React Flow, laid out left to right by dagre so edges don't cross: how it was
 * learned → the term (and other terms on the same column) → what it means (its table and filter, one box) and the
 * tables it isn't → the guides and definitions on that table. Pure: tested apart from the drawing.
 */
const ON_MAX = 6;

const KIND: Record<string, string> = {
  term: "Term",
  column: "Column",
  table: "Table",
  guide: "Guide",
  dataset: "Dataset",
  metric: "Metric",
  learning: "How it was learned",
};

/** schema.table → the table's name, and its schema for the label. */
const split = (fq: string) => {
  const parts = fq.split(".");
  return { name: parts.at(-1) ?? fq, schema: parts.length > 1 ? parts.slice(0, -1).join(".") : null };
};

export function layoutTopicFlow(graph: TopicGraph): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const term = graph.nodes.find((n) => n.role === "term");
  if (!term) return { nodes: [], edges: [] };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const tableOf = new Map(graph.edges.filter((e) => e.rel === "PART_OF").map((e) => [e.src, e.dst]));
  // The column a term means and its table are one box: "subscriptions, where status is active".
  const boxOf = (id: string) => (byId.get(id)?.kind === "column" && tableOf.get(id) ? (tableOf.get(id) as string) : id);
  const { nodes, edges, put, link } = flowBuilder();

  const href = (n: TopicGraph["nodes"][number]): string | null => {
    switch (n.kind) {
      case "term":
        return `/knowledge/glossary/${n.id}`;
      case "table":
        return n.connectionId ? `/data/sources/${n.connectionId}/catalog?table=${n.id}` : null;
      case "guide":
        return `/knowledge/guides/${n.id}`;
      case "dataset":
        return `/knowledge/datasets/${n.id}`;
      case "metric":
        return `/knowledge/metrics/${n.id}`;
      case "learning":
        return "#how-it-was-learned";
      default:
        return null;
    }
  };

  // Other terms on the same column are named on its box, not drawn: the diagram stays about this one.
  const others = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (e.rel === "MEANS" && byId.get(e.src)?.role === "sibling") {
      others.set(boxOf(e.dst), [...(others.get(boxOf(e.dst)) ?? []), byId.get(e.src)?.title ?? ""]);
    }
  }
  const withOthers = (id: string, detail: string | null) =>
    others.get(id)?.length ? `${detail ? `${detail}. ` : ""}Other terms on it: ${others.get(id)?.join(", ")}` : detail;
  for (const n of graph.nodes) {
    if (n.role === "sibling") continue;
    if (n.role === "means" && n.kind === "column" && tableOf.get(n.id)) {
      const table = byId.get(tableOf.get(n.id) as string);
      const { name, schema } = split(table?.title ?? n.title);
      const column = n.title.split(".").at(-1) ?? n.title;
      const where = n.detail?.includes("where it's") ? n.detail.split("where it's ")[1] : null;
      put(table?.id ?? n.id, {
        kind: "table",
        label: `What it means${schema ? ` · ${schema}` : ""}`,
        title: name,
        sub: where ? `where ${column} is ${where}` : `its ${column}`,
        full: table?.title ?? n.title,
        detail: withOthers(table?.id ?? n.id, n.detail),
        href: table ? href(table) : null,
        tone: "plain",
      });
      continue;
    }
    if (n.role === "table" || (n.kind === "column" && tableOf.get(n.id))) continue;
    if (n.kind === "table") {
      const { name, schema } = split(n.title);
      put(n.id, {
        kind: "table",
        label: `${n.role === "isnt" ? "Not this table" : "Table"}${schema ? ` · ${schema}` : ""}`,
        title: name,
        sub: null,
        full: n.title,
        detail: n.detail,
        href: href(n),
        tone: n.role === "isnt" ? "isnt" : "plain",
      });
      continue;
    }
    put(n.id, {
      kind: n.kind,
      label: KIND[n.kind] ?? n.kind,
      title: n.title,
      sub: null,
      detail: n.detail,
      href: href(n),
      tone: n.role === "term" ? "term" : n.role === "learned" ? "learned" : "plain",
    });
  }

  // Edges as they read, left to right; what's on a table hangs off it (at most six, then "+N more").
  const onCount = new Map<string, number>();
  for (const e of graph.edges) {
    const src = byId.get(e.src);
    if (e.rel === "MEANS" && src?.role === "term") link(term.id, boxOf(e.dst), "means");
    else if (e.rel === "IS_NOT") link(term.id, e.dst, "isn't", true);
    else if (e.rel === "ABOUT" && src?.role === "learned") link(e.src, term.id);
    else if ((e.rel === "ABOUT" || e.rel === "DEFINED_ON") && src?.role === "on") {
      const at = boxOf(e.dst);
      const n = (onCount.get(at) ?? 0) + 1;
      onCount.set(at, n);
      if (n <= ON_MAX) link(at, e.src);
      else nodes.delete(e.src);
    }
  }
  for (const [at, n] of onCount) {
    if (n > ON_MAX) {
      const id = `more:${at}`;
      put(id, {
        kind: "more",
        label: "And more",
        title: `${n - ON_MAX} more on this table`,
        sub: null,
        detail: "Listed under On its table, below.",
        href: "#on-its-table",
        tone: "plain",
      });
      link(at, id);
    }
  }
  // A box with nothing joining it (left out above) isn't drawn.
  for (const id of [...nodes.keys()]) {
    if (id !== term.id && !edges.some((e) => e.source === id || e.target === id)) nodes.delete(id);
  }

  const at = place(nodes, edges);
  // "N more on this table" goes last in its column, whatever order dagre chose.
  for (const id of nodes.keys()) {
    if (!id.startsWith("more:")) continue;
    const more = at.get(id);
    if (!more) continue;
    const below = [...at.entries()]
      .filter(([other, p]) => other !== id && p.x === more.x && p.y > more.y)
      .sort((a, b) => b[1].y - a[1].y)[0]?.[1];
    if (below) [more.y, below.y] = [below.y, more.y];
  }
  return { nodes: flowNodes(nodes, at), edges };
}
