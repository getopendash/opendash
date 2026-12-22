import type { DatasetMap } from "@opendash/core";
import { FlowDiagram } from "@/components/flow/flow-diagram";
import { layoutDatasetMap } from "@/lib/dataset-map-flow";

/** How to read the arrows: the rule the compiler joins by, in one sentence. */
export const JOINS_RULE =
  "An arrow runs from many rows to one. A metric can be grouped by the fields of every dataset its dataset's arrows lead to, never against an arrow: that would count rows more than once. Hover a dataset to see what its metrics reach.";

/**
 * A source's datasets and how they join, as a diagram (its layout: lib/dataset-map-flow.ts). Around one dataset
 * (`focus`, its ref), only its neighbourhood. Nothing is drawn when nothing joins; the datasets that join nothing are
 * named under the drawing.
 */
export function DatasetMapView({ map, source, focus }: { map: DatasetMap; source: string; focus?: string }) {
  const flow = layoutDatasetMap(map, focus);
  if (flow.nodes.length < 2) return null;
  return (
    <div className="flex flex-col gap-2">
      <FlowDiagram
        flow={{ nodes: flow.nodes, edges: flow.edges, ...(flow.reach ? { reach: flow.reach } : {}) }}
        label={`How ${source}'s datasets join`}
      />
      <p className="text-small text-muted-tertiary">
        {JOINS_RULE}
        {flow.alone.length ? ` Not drawn, joining nothing: ${flow.alone.join(", ")}.` : ""}
      </p>
    </div>
  );
}
