import type { DefinitionUsage } from "@opendash/core";
import { type Flow, flowBuilder, flowNodes, place } from "./flow";

/**
 * A definition's Used by as a diagram: what moves when it changes, left to right. A metric: the dataset it's built
 * on, the metric, what reads it. A dataset: the dataset, its metrics, and each dependent on the metric it reads (on
 * the dataset itself when it reads none). Dashboards someone else keeps private are one box, counted and never named,
 * as in the list. Each kind shows at most six, then how many more. Pure.
 */
const GROUP_MAX = 6;
const METRICS_MAX = 8;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface ImpactRoot {
  id: string;
  kind: "dataset" | "metric";
  title: string;
  /** A metric's dataset, when it has a page. */
  dataset?: { id: string; title: string } | null;
}

export function layoutImpactFlow(root: ImpactRoot, usage: DefinitionUsage): Flow {
  const { nodes, edges, put, link } = flowBuilder();
  put(root.id, {
    kind: root.kind,
    label: root.kind === "metric" ? "This metric" : "This dataset",
    title: root.title,
    sub: null,
    detail: "What's to its right moves when it changes.",
    href: null,
    tone: "term",
  });
  if (root.dataset) {
    put(root.dataset.id, {
      kind: "dataset",
      label: "Dataset",
      title: root.dataset.title,
      sub: null,
      detail: "The dataset it's built on: a change there reaches this metric too.",
      href: `/knowledge/datasets/${root.dataset.id}`,
      tone: "plain",
    });
    link(root.dataset.id, root.id, null, false, { arrow: true });
  }
  // A dataset's metrics: those something reads first, so what's cut is what nothing hangs off.
  const read = new Set(Object.values(usage.via).flat());
  const metrics =
    root.kind === "dataset"
      ? [...usage.metrics].sort(
          (a, b) => Number(read.has(b.id) || b.id in usage.evalsBy) - Number(read.has(a.id) || a.id in usage.evalsBy),
        )
      : [];
  for (const m of metrics.slice(0, METRICS_MAX)) {
    put(m.id, {
      kind: "metric",
      label: "Metric",
      title: m.title,
      sub: null,
      detail: "A metric on this dataset.",
      href: `/knowledge/metrics/${m.id}`,
      tone: "plain",
    });
    link(root.id, m.id, null, false, { arrow: true });
  }
  const more = (key: string, n: number, what: string, href: string | null) => {
    if (n <= 0) return;
    put(`more:${key}`, {
      kind: "more",
      label: "And more",
      title: `${n} more ${what}`,
      sub: null,
      detail: "Listed under Used by.",
      href,
      tone: "plain",
    });
    link(root.id, `more:${key}`, null, false, { arrow: true });
  };
  more("metrics", metrics.length - METRICS_MAX, metrics.length - METRICS_MAX === 1 ? "metric" : "metrics", null);

  /** A dependent hangs off each definition it reads that's drawn, or off the root. */
  const hang = (id: string) => {
    const from = (usage.via[id] ?? []).filter((v) => nodes.has(v));
    for (const f of from.length ? from : [root.id]) link(f, id, null, false, { arrow: true });
  };
  const group = (
    key: string,
    items: { id: string; title: string }[],
    label: string,
    plural: string,
    href: (id: string) => string,
    detail: string,
  ) => {
    for (const i of items.slice(0, GROUP_MAX)) {
      put(i.id, { kind: key, label, title: i.title, sub: null, detail, href: href(i.id), tone: "plain" });
      hang(i.id);
    }
    const left = items.length - GROUP_MAX;
    more(key, left, left === 1 ? label.toLowerCase() : plural, null);
  };
  group(
    "dashboard",
    usage.dashboards.visible,
    "Dashboard",
    "dashboards",
    (id) => `/dashboards/${id}`,
    "Its numbers come from this definition.",
  );
  if (usage.dashboards.hidden) {
    put("private", {
      kind: "dashboard",
      label: "Private",
      title: count(usage.dashboards.hidden, "private dashboard"),
      sub: null,
      detail: "Dashboards other people keep private: counted, never named.",
      href: null,
      tone: "learned",
    });
    link(root.id, "private", null, false, { arrow: true });
  }
  group(
    "verified",
    usage.verifiedQueries,
    "Verified query",
    "verified queries",
    (id) => `/knowledge/verified/${id}`,
    "A question your team verified: it recompiles from this definition each time it's followed.",
  );
  group("goal", usage.goals, "Goal", "goals", () => "/settings/goals", "Its progress is measured by this metric.");
  // Eval questions are counted, by the metric they name; with no metric drawn for them, on the root.
  let drawn = 0;
  for (const [metric, n] of Object.entries(usage.evalsBy)) {
    if (!nodes.has(metric) || !n) continue;
    drawn += 1;
    put(`evals:${metric}`, {
      kind: "evals",
      label: "Evals",
      title: count(n, "eval question"),
      sub: null,
      detail: "Active eval questions whose reference names it: they're checked against it on every run.",
      href: "/knowledge/evals",
      tone: "plain",
    });
    link(metric, `evals:${metric}`, null, false, { arrow: true });
  }
  if (!drawn && usage.evalQuestions) {
    put("evals", {
      kind: "evals",
      label: "Evals",
      title: count(usage.evalQuestions, "eval question"),
      sub: null,
      detail: "Active eval questions whose reference names it.",
      href: "/knowledge/evals",
      tone: "plain",
    });
    link(root.id, "evals", null, false, { arrow: true });
  }
  // On its own, or with only what it's built on, there's nothing that moves: the list says so in words.
  if (nodes.size - (root.dataset ? 1 : 0) < 2) return { nodes: [], edges: [] };
  return { nodes: flowNodes(nodes, place(nodes, edges)), edges };
}
