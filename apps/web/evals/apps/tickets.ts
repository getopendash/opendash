import type { Definition } from "@opendash/apps/dashboard";
import type { Catalog, WireResult } from "@opendash/apps/protocol";

/** A support queue over the demo company's tickets, as an App's manifest declares it, and fixed rows to draw. */
export const CONNECTION = "0190a000-0000-7000-8000-0000000000c1";
const source = { connection: CONNECTION, dataset: "tickets" };

export const manifest: Definition = {
  version: 2,
  title: "Ticket queue",
  filters: {},
  queries: {
    q_queue: {
      source,
      filters: {},
      select: ["id", "subject", "account", "priority", "opened", "waiting_days", "paid"],
      key: "id",
      work: { statuses: ["Taking it", "Waiting on them", "Done"] },
      rows: { pageSizes: [25] },
    },
    q_all: {
      source,
      filters: {},
      select: ["id", "subject", "account", "priority", "opened", "waiting_days", "paid"],
      key: "id",
    },
    // Another dataset whose rows have the same keys, and a page longer than one read of the work.
    q_refunds: {
      source: { connection: CONNECTION, dataset: "refunds" },
      filters: {},
      select: ["id", "subject"],
      key: "id",
      work: { statuses: ["Taking it", "Done"] },
    },
    q_long: {
      source,
      filters: {},
      select: ["id", "subject"],
      key: "id",
      page: 250,
      work: { statuses: ["Taking it", "Done"] },
    },
    q_late: {
      source,
      filters: {},
      select: ["id", "late", "priority"],
      key: "id",
      work: { statuses: ["Taking it", "Done"] },
    },
    q_waiting: { source, filters: {}, measures: { waiting: ["count"] } },
    q_week: { source, filters: {}, measures: { tickets: ["count"] }, by: ["opened:week"] },
    // Two groups a row, and a measure that doesn't add up: what a page totals itself.
    q_mix: {
      source,
      filters: {},
      measures: { paid: ["sum", "paid"], waited: ["avg", "waiting_days"] },
      by: ["opened:month", "priority"],
    },
  },
} as Definition;

/** The dataset as the source's catalog has it: what types an App's rows. */
export const catalogs: Record<string, Catalog> = {
  [CONNECTION]: {
    tickets: {
      title: "Tickets",
      key: "id",
      columns: {
        id: { kind: "number" },
        subject: { kind: "text" },
        account: { kind: "text" },
        priority: { kind: "text" },
        opened: { kind: "date" },
        waiting_days: { kind: "number" },
        paid: { kind: "number" },
        late: { kind: "text" },
      },
    },
    refunds: { title: "Refunds", key: "id", columns: { id: { kind: "number" }, subject: { kind: "text" } } },
  },
};

const SUBJECTS = [
  "Charged twice this month, please refund the second payment",
  "Export to CSV is slow and times out for reports over a year",
  "Can't sign in after we moved to single sign-on yesterday",
  "Question about the invoice address for our new office",
];
const row = (i: number) => [
  5000 + i,
  SUBJECTS[i % SUBJECTS.length] as string,
  ["Northwind Traders", "Fabrikam", "Contoso Pharmaceuticals", "Tailspin Toys"][i % 4] as string,
  ["urgent", "high", "normal"][i % 3] as string,
  `2026-09-${String(1 + (i % 28)).padStart(2, "0")}`,
  36 - (i % 30),
  1200 + i * 35,
];
const NAMES = ["id", "subject", "account", "priority", "opened", "waiting_days", "paid"];
const KINDS = ["number", "text", "text", "text", "date", "number", "number"] as const;

/** What the warehouse would say to one of these queries. */
export function answer(ask: { query: string; record?: string | number }): Omit<WireResult, "requestId"> {
  const at = { asOf: "2026-10-07T08:00:00.000Z", dataset: "tickets", truncated: false, hidden: [] };
  const q = ask.query;
  if (q === "q_waiting") {
    return { ...at, columns: [{ name: "waiting", kind: "number", values: [412] }], rowCount: 1, total: 1 };
  }
  // A yes/no column, as the wire carries it.
  if (q === "q_late") {
    const columns = [
      { name: "id", kind: "number" as const, values: [1, 2, 3] },
      { name: "late", kind: "text" as const, values: ["true", "false", null] },
      { name: "priority", kind: "text" as const, values: ["high", "true", "low"] },
    ];
    return { ...at, key: "id", columns, rowCount: 3, total: 3 };
  }
  if (q === "q_week") {
    const weeks = Array.from({ length: 10 }, (_, i) =>
      new Date(Date.UTC(2026, 6, 27 + i * 7)).toISOString().slice(0, 10),
    );
    return {
      ...at,
      columns: [
        { name: "opened_week", kind: "date", values: weeks },
        { name: "tickets", kind: "number", values: weeks.map((_, i) => 40 + ((i * 17) % 30)) },
      ],
      rowCount: weeks.length,
      total: weeks.length,
    };
  }
  if (q === "q_mix") {
    const groups = ["2026-07-01", "2026-08-01", "2026-09-01"].flatMap((m) =>
      ["urgent", "high", "normal"].map((p) => [m, p]),
    );
    const columns = [
      { name: "opened_month", kind: "date" as const, values: groups.map(([m]) => m as string) },
      { name: "priority", kind: "text" as const, values: groups.map(([, p]) => p as string) },
      { name: "paid", kind: "number" as const, values: groups.map((_, i) => 1000 + i * 137) },
      { name: "waited", kind: "number" as const, values: groups.map((_, i) => 3 + i) },
    ];
    return { ...at, columns, rowCount: groups.length, total: groups.length };
  }
  const names = q === "q_refunds" || q === "q_long" ? NAMES.slice(0, 2) : NAMES;
  const rows = Array.from({ length: q === "q_long" ? 250 : 25 }, (_, i) => row(i)).filter(
    (r) => ask.record === undefined || String(r[0]) === String(ask.record),
  );
  return {
    ...at,
    key: "id",
    columns: names.map((name, c) => ({ name, kind: KINDS[c] as "number", values: rows.map((r) => r[c] as string) })),
    rowCount: rows.length,
    total: rows.length,
  };
}
