import type { DatasetMap } from "@opendash/core";
import { describe, expect, it } from "vitest";
import { layoutDatasetMap } from "../lib/dataset-map-flow";

const node = (ref: string, metrics: string[] = [], status: DatasetMap["datasets"][number]["status"] = "verified") => ({
  id: `id-${ref}`,
  ref,
  label: ref[0]?.toUpperCase() + ref.slice(1),
  grain: `one row per ${ref}`,
  status,
  measures: 2,
  metrics: metrics.map((name) => ({ id: `m-${name}`, name, label: name })),
});
const n1 = (many: string, one: string, on = `${one}_id`): DatasetMap["joins"][number] => ({
  many,
  one,
  type: "n:1",
  on: [[on, "id"]],
});
const map: DatasetMap = {
  datasets: [
    node("items", ["Items sold"]),
    node("orders", ["Orders", "Revenue"]),
    node("customers"),
    node("regions", [], "proposed"),
    node("audit_log"),
  ],
  joins: [n1("items", "orders", "order_id"), n1("orders", "customers", "customer_id"), n1("customers", "regions")],
};

describe("a source's datasets as a diagram", () => {
  it("runs from many rows to one, left to right, and names what joins nothing", () => {
    const { nodes, edges, alone } = layoutDatasetMap(map);
    const x = (ref: string) => nodes.find((n) => n.id === `id-${ref}`)?.position.x ?? Number.NaN;
    expect(x("items")).toBeLessThan(x("orders"));
    expect(x("orders")).toBeLessThan(x("customers"));
    expect(x("customers")).toBeLessThan(x("regions"));
    expect(nodes.map((n) => n.id)).not.toContain("id-audit_log");
    expect(alone).toEqual(["Audit_log"]);
    expect(edges.map((e) => [e.source, e.target, e.data.label])).toEqual([
      ["id-items", "id-orders", "order_id · n:1"],
      ["id-orders", "id-customers", "customer_id · n:1"],
      ["id-customers", "id-regions", "regions_id · n:1"],
    ]);
    // Many to one has a direction, so a head.
    expect(edges.every((e) => e.data.arrow)).toBe(true);
  });

  it("says on each dataset what its metrics can be grouped by, and lights exactly those", () => {
    const { nodes, reach } = layoutDatasetMap(map);
    const orders = nodes.find((n) => n.id === "id-orders");
    expect(orders?.data).toMatchObject({
      label: "Dataset",
      title: "Orders",
      sub: "2 metrics · 2 measures",
      href: "/knowledge/datasets/id-orders",
      tone: "plain",
    });
    expect(orders?.data.detail).toBe(
      "2 metrics: Orders and Revenue. They can be grouped by its own fields and those of Customers and Regions.",
    );
    expect(reach?.["id-orders"]).toEqual(["id-customers", "id-regions"]);
    // The far end reaches nothing: against an arrow would repeat its rows.
    expect(reach?.["id-regions"]).toEqual([]);
    expect(nodes.find((n) => n.id === "id-regions")?.data).toMatchObject({
      label: "Dataset · proposed",
      tone: "draft",
    });
    expect(nodes.find((n) => n.id === "id-regions")?.data.detail).toContain("its own fields only");
  });

  it("around one dataset, draws what joins it and what its metrics reach", () => {
    // Orders: items join it, and it reaches customers and, through them, regions.
    const around = layoutDatasetMap(map, "orders");
    expect(around.nodes.map((n) => n.id).sort()).toEqual(["id-customers", "id-items", "id-orders", "id-regions"]);
    expect(around.nodes.find((n) => n.id === "id-orders")?.data.tone).toBe("term");
    expect(around.alone).toEqual([]);
    // Regions: only what joins it. What joins that (orders, items) is another dataset's picture.
    expect(
      layoutDatasetMap(map, "regions")
        .nodes.map((n) => n.id)
        .sort(),
    ).toEqual(["id-customers", "id-regions"]);
    // One that joins nothing has no diagram.
    expect(layoutDatasetMap(map, "audit_log").nodes).toHaveLength(1);
  });

  it("says a join's column at rest only while there's room, and always once it's lit", () => {
    const hub: DatasetMap = {
      datasets: ["a", "b", "c", "d", "e", "hub"].map((ref) => node(ref)),
      joins: ["a", "b", "c", "d", "e"].map((ref) => n1(ref, "hub")),
    };
    const { edges } = layoutDatasetMap(hub);
    expect(edges.map((e) => e.data.label)).toEqual(["n:1", "n:1", "n:1", "n:1", "n:1"]);
    expect(edges[0]?.data).toMatchObject({ lit: "hub_id = id · n:1", arrow: true });
  });

  it("names a join by its kind alone when its column is long or it has several", () => {
    const { edges } = layoutDatasetMap({
      datasets: [node("a"), node("b"), node("c")],
      joins: [
        n1("a", "b", "a_very_long_column_name"),
        {
          many: "b",
          one: "c",
          type: "1:1",
          on: [
            ["x", "x"],
            ["y", "y"],
          ],
        },
      ],
    });
    expect(edges.map((e) => e.data.label)).toEqual(["n:1", "1:1"]);
    // A one-to-one is read both ways: no head. Its columns are named once, when both sides call them the same.
    expect(edges[1]?.data).toMatchObject({ arrow: false, lit: "x, y · 1:1" });
  });
});
