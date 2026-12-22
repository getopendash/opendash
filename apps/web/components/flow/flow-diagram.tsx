"use client";

import "@xyflow/react/dist/base.css";
import { Button, Tooltip } from "@heroui/react";
import {
  type Edge,
  type EdgeProps,
  getBezierPath,
  Handle,
  type Node,
  type NodeProps,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { Maximize, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { createContext, useContext, useMemo, useState } from "react";
import { extentOf, type Flow, type FlowEdge, type FlowNodeData } from "@/lib/flow";

type TopicNode = Node<FlowNodeData, "topic">;
type TopicEdge = Edge<FlowEdge["data"], "topic">;

/**
 * What the pointer is on, and what lights with it: everything else dims. `along` is a diagram that lights more than a
 * box's neighbours (its `reach`): there an edge lights when both its ends do.
 */
const Focus = createContext<{ on: string | null; near: Set<string>; along: boolean }>({
  on: null,
  near: new Set(),
  along: false,
});

const TONE: Record<FlowNodeData["tone"], string> = {
  term: "border-accent bg-accent-soft",
  isnt: "border-danger bg-surface-secondary",
  learned: "border-border bg-surface-tertiary",
  plain: "border-border bg-surface-secondary",
  draft: "border-dashed border-border bg-surface",
};

function TopicNodeView({ id, data }: NodeProps<TopicNode>) {
  const focus = useContext(Focus);
  const dim = focus.on !== null && focus.on !== id && !focus.near.has(id);
  return (
    <Tooltip delay={250} closeDelay={0}>
      {/* The trigger fills the node, so the box is the node's full size and edges meet its sides. */}
      <Tooltip.Trigger className="block h-full w-full">
        <div
          className={`flex h-full w-full flex-col justify-center gap-0.5 rounded-xl border px-3 py-2 transition-opacity ${TONE[data.tone]} ${
            data.href ? "cursor-pointer hover:border-accent" : ""
          } ${dim ? "opacity-35" : ""}`}
        >
          <Handle type="target" position={Position.Left} isConnectable={false} className="invisible" />
          <span className={`truncate text-micro ${data.tone === "isnt" ? "text-danger" : "text-muted"}`}>
            {data.label}
          </span>
          <span className={`line-clamp-2 break-words text-body ${data.tone === "term" ? "font-medium" : ""}`}>
            {data.title}
          </span>
          {data.sub ? <span className="truncate text-small text-muted">{data.sub}</span> : null}
          <Handle type="source" position={Position.Right} isConnectable={false} className="invisible" />
        </div>
      </Tooltip.Trigger>
      <Tooltip.Content>
        <span className="flex max-w-xs flex-col gap-0.5">
          <span className="font-medium">{data.full}</span>
          {data.detail ? <span>{data.detail}</span> : null}
          {data.href ? <span className="text-muted">Click to open</span> : null}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}

function TopicEdgeView({ id, source, target, sourceX, sourceY, targetX, targetY, data }: EdgeProps<TopicEdge>) {
  const focus = useContext(Focus);
  const lights = (id: string) => focus.on === id || focus.near.has(id);
  const lit =
    focus.on !== null && (focus.along ? lights(source) && lights(target) : focus.on === source || focus.on === target);
  const dim = focus.on !== null && !lit;
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition: Position.Right,
    targetX,
    targetY,
    targetPosition: Position.Left,
  });
  const tone = data?.isnt ? "stroke-danger" : lit ? "stroke-accent" : "stroke-border";
  const head = data?.isnt ? "fill-danger" : lit ? "fill-accent" : "fill-border";
  const label = (lit && data?.lit) || data?.label;
  return (
    <g className={`transition-opacity ${dim ? "opacity-25" : ""}`}>
      <path
        id={id}
        d={path}
        fill="none"
        strokeWidth={lit ? 1.75 : 1.25}
        strokeDasharray={data?.isnt ? "5 4" : undefined}
        className={tone}
      />
      {data?.arrow ? (
        // The edge reaches its target's left side level: the head points right.
        <path
          d={`M ${targetX - 7} ${targetY - 4} L ${targetX} ${targetY} L ${targetX - 7} ${targetY + 4} Z`}
          className={head}
        />
      ) : null}
      {label ? (
        <text
          x={labelX}
          y={labelY + 4}
          textAnchor="middle"
          paintOrder="stroke"
          strokeWidth={4}
          strokeLinejoin="round"
          className={`stroke-surface text-micro ${data?.isnt ? "fill-danger" : "fill-muted"}`}
        >
          {label}
        </text>
      ) : null}
    </g>
  );
}

const nodeTypes = { topic: TopicNodeView };
const edgeTypes = { topic: TopicEdgeView };

function Zoom() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <Panel position="top-right" className="flex gap-1">
      <Button size="sm" variant="ghost" isIconOnly aria-label="Zoom in" onPress={() => zoomIn({ duration: 150 })}>
        <Plus className="size-3.5" aria-hidden />
      </Button>
      <Button size="sm" variant="ghost" isIconOnly aria-label="Zoom out" onPress={() => zoomOut({ duration: 150 })}>
        <Minus className="size-3.5" aria-hidden />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        isIconOnly
        aria-label="Fit it all in"
        onPress={() => fitView({ duration: 200, padding: 0.12 })}
      >
        <Maximize className="size-3.5" aria-hidden />
      </Button>
    </Panel>
  );
}

/** Its frame's height, in steps, from the drawing's own (so a small one isn't lost in a tall frame). */
const frame = (height: number) => (height <= 220 ? "h-72" : height <= 320 ? "h-96" : height <= 440 ? "h-120" : "h-140");

/**
 * A diagram of boxes and arrows, drawn with React Flow from a layout made elsewhere (lib/flow.ts and each diagram's
 * own). Hover a box for its whole name and what it is, and to see what it's joined to; click to open it. The wheel
 * scrolls the page; the buttons zoom. Nothing is drawn for fewer than two boxes: the page says it in words.
 */
export function FlowDiagram({ flow, label }: { flow: Flow; label?: string }) {
  const router = useRouter();
  // React Flow marks its root "light" or "dark", which are the theme's own classes too: it must say the app's theme,
  // or everything inside it takes the other theme's tokens.
  const { resolvedTheme } = useTheme();
  const [on, setOn] = useState<string | null>(null);
  const near = useMemo(
    () =>
      new Set(
        on === null
          ? []
          : (flow.reach?.[on] ??
              flow.edges.flatMap((e) => (e.source === on ? [e.target] : e.target === on ? [e.source] : []))),
      ),
    [flow, on],
  );
  if (flow.nodes.length < 2) return null;
  const extent = extentOf(flow.nodes);
  return (
    <figure aria-label={label} className={`${frame(extent.height)} w-full rounded-xl border border-border bg-surface`}>
      {resolvedTheme ? (
        <ReactFlowProvider>
          <Focus.Provider value={{ on, near, along: flow.reach !== undefined }}>
            <ReactFlow<TopicNode, TopicEdge>
              colorMode={resolvedTheme === "dark" ? "dark" : "light"}
              nodes={flow.nodes}
              edges={flow.edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
              minZoom={0.3}
              maxZoom={1.5}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              zoomOnScroll={false}
              zoomOnDoubleClick={false}
              panOnScroll={false}
              preventScrolling={false}
              proOptions={{ hideAttribution: true }}
              onNodeMouseEnter={(_, n) => setOn(n.id)}
              onNodeMouseLeave={() => setOn(null)}
              onNodeClick={(_, n) => {
                if (!n.data.href) return;
                if (n.data.href.startsWith("#")) window.location.hash = n.data.href;
                else router.push(n.data.href);
              }}
            >
              <Zoom />
            </ReactFlow>
          </Focus.Provider>
        </ReactFlowProvider>
      ) : null}
    </figure>
  );
}
