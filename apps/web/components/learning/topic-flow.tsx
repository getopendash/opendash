"use client";

import type { TopicGraph } from "@opendash/core";
import { useMemo } from "react";
import { FlowDiagram } from "@/components/flow/flow-diagram";
import { layoutTopicFlow } from "@/lib/topic-flow";

/**
 * A topic's diagram, laid out by dagre: how it was learned, the term, what it means and the tables it isn't, and
 * what's on that table. Drawn as every diagram is (components/flow/flow-diagram.tsx).
 */
export function TopicFlow({ graph }: { graph: TopicGraph }) {
  const flow = useMemo(() => layoutTopicFlow(graph), [graph]);
  return <FlowDiagram flow={flow} />;
}
