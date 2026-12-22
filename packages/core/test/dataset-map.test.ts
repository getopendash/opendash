// A source's datasets and how they join, without a database: each relationship once, from many to one whichever side
// declared it, and what a dataset's metrics reach along them, which is what the compiler lets a metric group by.
import { describe, expect, it } from "vitest";
import { type DatasetSpec, datasetMap, demoPack, type MetricSpec, metricFields, modelFromYaml, reachOf } from "../src";

const dataset = (ref: string, relationships: DatasetSpec["relationships"] = []): DatasetSpec => ({
  ref,
  label: ref.toUpperCase(),
  sql: `select * from ${ref}`,
  grain: `one row per ${ref}`,
  primary_key: ["id"],
  columns: [{ name: "id", type: "string", dimension: false, synonyms: [] }],
  measures: [{ name: "n", expr: "count(*)", format: "number" }],
  segments: [],
  relationships,
});
const metric = (name: string, on: string): MetricSpec => ({
  name,
  label: name,
  description: name,
  dataset: on,
  measure: "n",
  segments: [],
  direction: "neutral",
  synonyms: [],
});
const items = (...specs: DatasetSpec[]) =>
  specs.map((spec) => ({ id: `id-${spec.ref}`, status: "verified" as const, spec }));

describe("a source's dataset map", () => {
  it("draws a join once, from many to one, whichever dataset declared it", () => {
    const map = datasetMap(
      items(
        dataset("orders", [{ to: "customers", type: "n:1", on: { customer_id: "id" } }]),
        // The same join, declared from the other side too, and one only the one side declares.
        dataset("customers", [
          { to: "orders", type: "1:n", on: { id: "customer_id" } },
          { to: "tickets", type: "1:n", on: { id: "customer_id" } },
        ]),
        dataset("tickets"),
      ),
      [{ id: "m", spec: metric("order_count", "orders") }],
    );
    expect(map.joins).toEqual([
      { many: "orders", one: "customers", type: "n:1", on: [["customer_id", "id"]] },
      { many: "tickets", one: "customers", type: "n:1", on: [["customer_id", "id"]] },
    ]);
    expect(map.datasets.find((d) => d.ref === "orders")).toMatchObject({
      id: "id-orders",
      measures: 1,
      metrics: [{ id: "m", name: "order_count" }],
    });
  });

  it("leaves out a relationship to a dataset that isn't there", () => {
    const map = datasetMap(items(dataset("orders", [{ to: "gone", type: "n:1", on: { gone_id: "id" } }])), []);
    expect(map.joins).toEqual([]);
  });

  it("reaches along many-to-one joins and across one-to-one, never against a many-to-one", () => {
    const map = datasetMap(
      items(
        dataset("items", [{ to: "orders", type: "n:1", on: { order_id: "id" } }]),
        dataset("orders", [{ to: "customers", type: "n:1", on: { customer_id: "id" } }]),
        dataset("customers", [{ to: "profiles", type: "1:1", on: { id: "id" } }]),
        dataset("profiles"),
      ),
      [],
    );
    expect(reachOf(map, "items")).toEqual(["customers", "orders", "profiles"]);
    expect(reachOf(map, "orders")).toEqual(["customers", "profiles"]);
    // One-to-one goes both ways; orders and items are many to a customer, so a customer can't read them.
    expect(reachOf(map, "profiles")).toEqual(["customers"]);
    expect(reachOf(map, "customers")).toEqual(["profiles"]);
  });

  it("reaches what the compiler lets each of the demo pack's metrics group by", () => {
    const { datasets, metrics } = demoPack("postgres");
    const built = modelFromYaml(datasets, metrics);
    if (!built.ok) throw new Error(built.problems.join("\n"));
    const map = datasetMap(
      [...built.model.datasets.values()].map((spec) => ({ id: spec.ref, status: "verified" as const, spec })),
      [...built.model.metrics.values()].map((spec) => ({ id: spec.name, spec })),
    );
    expect(map.joins.length).toBeGreaterThan(0);
    for (const m of built.model.metrics.values()) {
      const through = new Set(
        metricFields(built.model, m.name).flatMap((f) =>
          f.name.includes(".") ? [f.name.split(".")[0] as string] : [],
        ),
      );
      expect(reachOf(map, m.dataset), m.name).toEqual([...through].sort());
    }
  });
});
