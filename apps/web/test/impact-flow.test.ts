import type { DefinitionUsage } from "@opendash/core";
import { describe, expect, it } from "vitest";
import { layoutImpactFlow } from "../lib/impact-flow";

const none: DefinitionUsage = {
  metrics: [],
  dashboards: { visible: [], hidden: 0 },
  verifiedQueries: [],
  evalQuestions: 0,
  goals: [],
  via: {},
  evalsBy: {},
};
const pairs = (edges: { source: string; target: string }[]) => edges.map((e) => `${e.source}>${e.target}`).sort();

describe("what a definition is used by, as a diagram", () => {
  it("draws nothing when nothing depends on it, even with the dataset it's built on", () => {
    expect(layoutImpactFlow({ id: "ds", kind: "dataset", title: "Subscriptions" }, none).nodes).toEqual([]);
    expect(
      layoutImpactFlow({ id: "m", kind: "metric", title: "MRR", dataset: { id: "ds", title: "Subscriptions" } }, none)
        .nodes,
    ).toEqual([]);
  });

  it("puts a metric between its dataset and what reads it", () => {
    const { nodes, edges } = layoutImpactFlow(
      { id: "m", kind: "metric", title: "MRR", dataset: { id: "ds", title: "Subscriptions" } },
      {
        ...none,
        dashboards: { visible: [{ id: "d", title: "Revenue" }], hidden: 2 },
        verifiedQueries: [{ id: "q", title: "MRR lately?" }],
        goals: [{ id: "g", title: "MRR to $500k" }],
        evalQuestions: 3,
        via: { d: ["m"], q: ["m"], g: ["m"] },
        evalsBy: { m: 3 },
      },
    );
    expect(pairs(edges)).toEqual(["ds>m", "m>d", "m>evals:m", "m>g", "m>private", "m>q"]);
    const at = (id: string) => nodes.find((n) => n.id === id);
    expect(at("m")?.data).toMatchObject({ label: "This metric", tone: "term", href: null });
    expect(at("d")?.data).toMatchObject({ label: "Dashboard", title: "Revenue", href: "/dashboards/d" });
    // Private dashboards are counted, never named, and open nothing.
    expect(at("private")?.data).toMatchObject({ title: "2 private dashboards", href: null });
    expect(at("evals:m")?.data.title).toBe("3 eval questions");
    expect(at("ds")?.position.x).toBeLessThan(at("m")?.position.x ?? 0);
    expect(at("m")?.position.x).toBeLessThan(at("d")?.position.x ?? 0);
  });

  it("hangs a dataset's dependents off the metric they read, or off the dataset when they read none", () => {
    const { edges } = layoutImpactFlow(
      { id: "ds", kind: "dataset", title: "Subscriptions" },
      {
        ...none,
        metrics: [
          { id: "mrr", title: "MRR" },
          { id: "arpa", title: "ARPA" },
        ],
        dashboards: {
          visible: [
            { id: "d1", title: "Revenue" },
            { id: "d2", title: "Raw rows" },
          ],
          hidden: 0,
        },
        goals: [{ id: "g", title: "MRR to $500k" }],
        evalQuestions: 4,
        via: { d1: ["arpa", "mrr"], d2: ["ds"], g: ["mrr"] },
        evalsBy: { mrr: 4 },
      },
    );
    expect(pairs(edges)).toEqual(["arpa>d1", "ds>arpa", "ds>d2", "ds>mrr", "mrr>d1", "mrr>evals:mrr", "mrr>g"]);
  });

  it("shows six of a kind, then how many more, and counts evals on the root when no metric is drawn for them", () => {
    const boards = Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, title: `Board ${i}` }));
    const { nodes, edges } = layoutImpactFlow(
      { id: "m", kind: "metric", title: "MRR" },
      { ...none, dashboards: { visible: boards, hidden: 0 }, evalQuestions: 2 },
    );
    expect(nodes.filter((n) => n.data.kind === "dashboard")).toHaveLength(6);
    expect(nodes.find((n) => n.id === "more:dashboard")?.data.title).toBe("2 more dashboards");
    expect(pairs(edges)).toContain("m>evals");
  });

  it("keeps the metrics something reads when a dataset has more than fit", () => {
    const metrics = Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, title: `Metric ${i}` }));
    const { nodes, edges } = layoutImpactFlow(
      { id: "ds", kind: "dataset", title: "Subscriptions" },
      { ...none, metrics, goals: [{ id: "g", title: "Goal" }], via: { g: ["m9"] } },
    );
    expect(nodes.filter((n) => n.data.kind === "metric")).toHaveLength(8);
    expect(pairs(edges)).toContain("m9>g");
    expect(nodes.find((n) => n.id === "more:metrics")?.data.title).toBe("2 more metrics");
  });
});
