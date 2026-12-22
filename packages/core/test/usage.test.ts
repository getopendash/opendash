// "Used by": what depends on a metric or a dataset. A dataset counts its metrics' dependents; a dashboard someone
// keeps private is counted, never named.
import { uuidv7 } from "@opendash/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  definitionUsage,
  demoPack,
  installDefinitions,
  runMetricQuery,
  saveGoal,
  saveVerifiedQuery,
  sourceDatasetMap,
  submitQuestion,
  syncCases,
} from "../src";
import { type LearnedSource, learnedSource } from "./helpers/learned-source";

let s: LearnedSource;
const bob = uuidv7();
const ids: Record<string, { id: string; slug: string }> = {};
let revenue = "";
const as = (userId: string) => ({ orgId: s.orgId, userId });
const usage = (kind: "dataset" | "metric", slug: string, viewer = s.userId) =>
  s.tenant((tx) =>
    definitionUsage(tx, as(viewer), { id: ids[slug]?.id as string, kind, slug, connectionId: s.connectionId }),
  );
/** A private dashboard at its first version, each query asking a dataset of the source for one of its measures. */
async function dashboard(ownerId: string, title: string, queries: { dataset: string; measure: string }[]) {
  const id = uuidv7();
  await s.t.owner`insert into app.dashboard (org_id, id, title, owner_id, current_version)
    values (${s.orgId}, ${id}, ${title}, ${ownerId}, 1)`;
  const definition = {
    queries: Object.fromEntries(
      queries.map((q) => [
        q.measure,
        {
          source: { connection: s.connectionId, dataset: q.dataset },
          measures: { [q.measure]: ["measure", q.measure] },
        },
      ]),
    ),
  };
  await s.t.owner`
    insert into app.dashboard_version (org_id, dashboard_id, version, definition, runtime_hash, revision, author_id)
    values (${s.orgId}, ${id}, 1, ${s.t.owner.json(definition)}, ${"0".repeat(64)}, ${uuidv7()}, ${ownerId})`;
  return id;
}

beforeAll(async () => {
  s = await learnedSource();
  await s.tenant((tx) =>
    installDefinitions(tx, as(s.userId), s.connectionId, demoPack("postgres"), { status: "verified", source: "pack" }),
  );
  for (const r of await s.t.owner<{ id: string; slug: string }[]>`
    select id, slug from app.context_item where connection_id = ${s.connectionId} and kind in ('dataset', 'metric')`) {
    ids[r.slug] = r;
  }
  // Alice's dashboard on MRR, Bob's private one on churned MRR and MRR.
  revenue = await dashboard(s.userId, "Revenue", [{ dataset: "mrr_monthly", measure: "mrr" }]);
  await dashboard(bob, "Bob's churn", [
    { dataset: "churn", measure: "churned_mrr" },
    { dataset: "mrr_monthly", measure: "mrr" },
  ]);
  // A verified query saved from an answer's MRR query.
  const { runId } = await submitQuestion(
    { withTenant: s.deps.withTenant, boss: null },
    { orgId: s.orgId, userId: s.userId, connectionId: s.connectionId, text: "MRR lately?", channel: "web", model: "m" },
  );
  const m = await runMetricQuery(s.deps, {
    orgId: s.orgId,
    connectionId: s.connectionId,
    query: { metrics: ["mrr"], time: { grain: "month", range: { from: "2026-08-01", to: "2026-10-01" } } },
    mode: "execute",
    title: "MRR",
    requester: { type: "run", id: runId },
    now: new Date("2026-10-11T00:00:00Z"),
  });
  await s.tenant((tx) =>
    saveVerifiedQuery(tx, as(s.userId), {
      queryRunId: (m as { queryRunId: string }).queryRunId,
      question: "MRR lately?",
    }),
  );
  // Eval questions from the verified metrics.
  await s.tenant((tx) => syncCases(tx, s.orgId));
}, 300_000);

afterAll(async () => {
  await s?.close();
});

describe("used by", () => {
  it("lists a metric's dashboards, naming only those the person can open, its verified queries and eval questions", async () => {
    const u = await usage("metric", "mrr");
    expect(u.metrics).toEqual([]);
    expect(u.dashboards).toEqual({ visible: [{ id: expect.any(String), title: "Revenue" }], hidden: 1 });
    expect(u.verifiedQueries.map((q) => q.title)).toEqual(["MRR lately?"]);
    expect(u.evalQuestions).toBeGreaterThan(0);
    // Bob sees his own, and Alice's once she shares it.
    expect((await usage("metric", "mrr", bob)).dashboards).toEqual({
      visible: [{ id: expect.any(String), title: "Bob's churn" }],
      hidden: 1,
    });
    await s.t.owner`update app.dashboard set visibility = 'org' where id = ${revenue}`;
    expect((await usage("metric", "mrr", bob)).dashboards.visible.map((d) => d.title)).toEqual([
      "Bob's churn",
      "Revenue",
    ]);
  });

  it("lists the goals a metric measures, on the metric and on its dataset", async () => {
    await s.tenant((tx) =>
      saveGoal(tx, as(s.userId), { metricId: ids.mrr?.id as string, target: 500_000, due: "2099-12-31" }),
    );
    expect((await usage("metric", "mrr")).goals.map((g) => g.title)).toEqual([
      "Monthly recurring revenue to $500k by Dec 31, 2099",
    ]);
    expect((await usage("dataset", "mrr_monthly")).goals).toHaveLength(1);
    expect((await usage("metric", "churned_mrr")).goals).toEqual([]);
  });

  it("gives a dataset its metrics, and what depends on them", async () => {
    const dataset = Object.keys(ids).find((slug) => slug === "mrr_monthly") as string;
    const u = await usage("dataset", dataset);
    expect(u.metrics.length).toBeGreaterThan(0);
    expect(u.dashboards.visible.map((d) => d.title)).toContain("Revenue");
    expect(u.verifiedQueries.map((q) => q.title)).toEqual(["MRR lately?"]);
  });

  it("says which of a dataset's metrics each dependent reads, for the diagram", async () => {
    const mrr = ids.mrr?.id as string;
    const metric = await usage("metric", "mrr");
    // On a metric everything named reads the metric itself; a private dashboard is never keyed.
    expect(Object.keys(metric.via).sort()).toEqual(
      [...metric.dashboards.visible, ...metric.verifiedQueries, ...metric.goals].map((x) => x.id).sort(),
    );
    expect(new Set(Object.values(metric.via).flat())).toEqual(new Set([mrr]));
    expect(metric.evalsBy[mrr]).toBe(metric.evalQuestions);

    const dataset = await usage("dataset", "mrr_monthly");
    const board = dataset.dashboards.visible.find((d) => d.title === "Revenue")?.id as string;
    // Revenue asks for the mrr measure: it hangs off the metrics on that measure, MRR among them, not off the dataset.
    expect(dataset.via[board]).toContain(mrr);
    expect(dataset.via[board]).not.toContain(ids.mrr_monthly?.id);
    expect(dataset.via[dataset.verifiedQueries[0]?.id as string]).toEqual([mrr]);
    expect(dataset.via[dataset.goals[0]?.id as string]).toEqual([mrr]);
    expect(dataset.evalsBy[mrr]).toBeGreaterThan(0);
    for (const id of Object.keys(dataset.evalsBy)) expect(dataset.metrics.map((m) => m.id)).toContain(id);
    // A dashboard that reads the dataset for a measure no metric is on hangs off the dataset.
    const raw = await dashboard(s.userId, "Raw", [{ dataset: "mrr_monthly", measure: "no_such_measure" }]);
    expect((await usage("dataset", "mrr_monthly")).via[raw]).toEqual([ids.mrr_monthly?.id]);
  });

  it("maps the source's datasets and how they join, each join once from many to one", async () => {
    const map = await s.tenant((tx) => sourceDatasetMap(tx, s.orgId, s.connectionId));
    expect(map.datasets.map((d) => d.ref)).toContain("mrr_monthly");
    expect(map.datasets.find((d) => d.ref === "mrr_monthly")).toMatchObject({
      id: ids.mrr_monthly?.id,
      status: "verified",
      metrics: expect.arrayContaining([expect.objectContaining({ id: ids.mrr?.id, name: "mrr" })]),
    });
    expect(map.joins.length).toBeGreaterThan(0);
    const refs = new Set(map.datasets.map((d) => d.ref));
    for (const j of map.joins) expect(refs.has(j.many) && refs.has(j.one), `${j.many} > ${j.one}`).toBe(true);
    // A deleted dataset leaves the map, with its joins.
    const gone = map.joins[0]?.one as string;
    await s.t.owner`update app.context_item set deleted_at = now() where id = ${ids[gone]?.id ?? ""}`;
    const without = await s.tenant((tx) => sourceDatasetMap(tx, s.orgId, s.connectionId));
    expect(without.datasets.map((d) => d.ref)).not.toContain(gone);
    expect(without.joins.some((j) => j.many === gone || j.one === gone)).toBe(false);
    await s.t.owner`update app.context_item set deleted_at = null where id = ${ids[gone]?.id ?? ""}`;
  });

  it("is empty for a metric nothing uses", async () => {
    const unused = Object.keys(ids).find((slug) => !["mrr", "churned_mrr"].includes(slug) && slug.includes("csat"));
    const u = await usage("metric", unused as string);
    expect(u.dashboards).toEqual({ visible: [], hidden: 0 });
    expect(u.verifiedQueries).toEqual([]);
  });
});
