import { Graph, layout } from "@dagrejs/dagre";

/**
 * What every diagram of boxes and arrows shares (a topic's, a source's datasets, what a definition is used by):
 * a box's fields, its size, and the left-to-right layout dagre gives so edges don't cross. Pure: each diagram's own
 * layout builds its boxes and edges and is tested apart from the drawing (components/flow/flow-diagram.tsx).
 */
export type Tone = "term" | "isnt" | "plain" | "learned" | "draft";

export interface FlowNodeFields {
  kind: string;
  /** "Table · datawarehouse", "Guide"… */
  label: string;
  title: string;
  /** A second line: the filter it means. */
  sub: string | null;
  /** For the hover card: the whole name and what it is. */
  full: string;
  detail: string | null;
  href: string | null;
  tone: Tone;
}

/** React Flow keeps node data as a record. */
export type FlowNodeData = FlowNodeFields & Record<string, unknown>;

export interface FlowNode {
  id: string;
  type: "topic";
  position: { x: number; y: number };
  width: number;
  height: number;
  data: FlowNodeData;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  type: "topic";
  data: {
    label: string | null;
    isnt: boolean;
    /** What the label says while the edge is lit, when that's more than fits at rest (a join's column). */
    lit?: string;
    /** Drawn with an arrowhead at its target: a diagram whose edges have a direction worth saying. */
    arrow?: boolean;
  };
}

export interface Flow {
  nodes: FlowNode[];
  edges: FlowEdge[];
  /**
   * What lights up with a box under the pointer, by its id, when that's more than what it's joined to (a dataset:
   * every dataset its metrics can read). Without it, a box lights its neighbours.
   */
  reach?: Record<string, string[]>;
}

export const NODE_W = 216;
const LINE = 18;
/** Characters of a title on one line at the node's width. */
const PER_LINE = 26;

export const heightOf = (title: string, sub: string | null) =>
  12 + 16 + Math.min(2, Math.ceil(title.length / PER_LINE)) * LINE + (sub ? 16 : 0) + 12;

/** Boxes and edges collected in the order a diagram reads them; an edge to a box that isn't there is never added. */
export function flowBuilder() {
  const nodes = new Map<string, FlowNodeData>();
  const edges: FlowEdge[] = [];
  return {
    nodes,
    edges,
    put(id: string, data: Omit<FlowNodeFields, "full"> & { full?: string }) {
      nodes.set(id, { ...data, full: data.full ?? data.title });
    },
    link(
      source: string,
      target: string,
      label: string | null = null,
      isnt = false,
      more: { lit?: string; arrow?: boolean } = {},
    ) {
      if (
        nodes.has(source) &&
        nodes.has(target) &&
        source !== target &&
        !edges.some((e) => e.source === source && e.target === target)
      ) {
        edges.push({ id: `${source}->${target}`, source, target, type: "topic", data: { label, isnt, ...more } });
      }
    },
  };
}

/** Each box's centre, left to right along its edges. The centres can be moved before the boxes are made of them. */
export function place(nodes: Map<string, FlowNodeData>, edges: FlowEdge[]): Map<string, { x: number; y: number }> {
  const g = new Graph();
  g.setGraph({ rankdir: "LR", nodesep: 22, ranksep: 132, marginx: 8, marginy: 8 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const [id, d] of nodes) g.setNode(id, { width: NODE_W, height: heightOf(d.title, d.sub) });
  for (const e of edges) g.setEdge(e.source, e.target);
  layout(g);
  return new Map([...nodes.keys()].map((id) => [id, { x: g.node(id).x, y: g.node(id).y }]));
}

export function flowNodes(nodes: Map<string, FlowNodeData>, at: Map<string, { x: number; y: number }>): FlowNode[] {
  return [...nodes.entries()].map(([id, data]) => {
    const p = at.get(id) ?? { x: 0, y: 0 };
    const height = heightOf(data.title, data.sub);
    return {
      id,
      type: "topic" as const,
      position: { x: p.x - NODE_W / 2, y: p.y - height / 2 },
      width: NODE_W,
      height,
      data,
    };
  });
}

/** The drawing's size at zoom 1, for its frame. */
export function extentOf(nodes: FlowNode[]): { width: number; height: number } {
  if (!nodes.length) return { width: 0, height: 0 };
  const right = Math.max(...nodes.map((n) => n.position.x + n.width));
  const bottom = Math.max(...nodes.map((n) => n.position.y + n.height));
  const left = Math.min(...nodes.map((n) => n.position.x));
  const top = Math.min(...nodes.map((n) => n.position.y));
  return { width: right - left, height: bottom - top };
}
