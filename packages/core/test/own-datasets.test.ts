// An App's own dataset through the gateway, on each database: a count named like the table it counts is read as the
// count, never as that table's rows; and however a dataset's SQL hands on a personal column, no query over it returns
// one. Each statement is tried where an App reads: as the save checks it, as rows, and as a measure. ClickHouse and
// MySQL are skipped when they aren't up.
import { clickhouseAvailable, mysqlAvailable } from "@opendash/evals/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dashboards, runQuery } from "../src";
import { type LearnedSource, learnedSource } from "./helpers/learned-source";

const UP = { postgres: true, clickhouse: await clickhouseAvailable(), mysql: await mysqlAvailable() };

type Column = { name: string; type: "string" | "number" };

describe.each(["postgres", "clickhouse", "mysql"] as const)("own datasets on %s", (dialect) => {
  let s: LearnedSource;
  const own = (sql: string, columns: Column[]) => ({
    connection: s.connectionId,
    title: "People",
    sql: sql.replaceAll("{p}", s.prefix),
    columns,
  });
  /** The three statements an App's query over a dataset becomes, each run as the page would run it. */
  const everyWay = async (sql: string, columns: Column[]) => {
    const dataset = own(sql, columns);
    const probe = await dashboards.probeOwnDataset(s.deps, {
      orgId: s.orgId,
      name: "t_people",
      dataset: dataset as Parameters<typeof dashboards.probeOwnDataset>[1]["dataset"],
      requester: { type: "dashboard", id: null },
    });
    const loaded = dashboards.withOwn(
      {
        connectionId: s.connectionId,
        sourceName: "demo",
        dialect,
        catalog: {},
        datasets: new Map(),
        metrics: new Map(),
      },
      { datasets: { t_people: dataset } } as unknown as Parameters<typeof dashboards.withOwn>[1],
    );
    const names = columns.map((c) => c.name);
    const run = async (request: Record<string, unknown>) => {
      const compiled = dashboards.compileQuery(
        { from: "t_people", ...request },
        { datasets: { t_people: { columns: names } } },
        loaded,
      );
      return runQuery(s.deps, {
        orgId: s.orgId,
        connectionId: s.connectionId,
        sql: compiled.sql,
        params: compiled.params,
        mode: "execute",
        requester: { type: "dashboard", id: null },
      });
    };
    const last = names.at(-1) as string;
    return {
      probe,
      rows: await run({ select: names, sort: [`-${last}`], page: { size: 5 } }),
      measured: await run({ by: [names[0]], measures: { most: ["max", last] } }),
    };
  };

  beforeAll(async () => {
    if (UP[dialect]) s = await learnedSource({ dialect });
  }, 300_000);
  afterAll(async () => {
    await s?.close();
  });

  it.skipIf(!UP[dialect])("reads a count named like its table as the count", async () => {
    const r = await everyWay("select account_id, count(*) as users from {p}public.users group by account_id", [
      { name: "account_id", type: "number" },
      { name: "users", type: "number" },
    ]);
    expect(r.probe).toMatchObject({ ok: true, columns: [{ type: "number" }, { type: "number" }] });
    expect(r.rows.status, r.rows.error?.message).toBe("succeeded");
    expect(r.rows.columns.map((c) => c.name).slice(0, 2)).toEqual(["account_id", "users"]);
    expect(Number(r.rows.rows[0]?.[1])).toBeGreaterThan(0);
    expect(r.measured.status, r.measured.error?.message).toBe("succeeded");
  });

  // What each hands on, by the name the App would read it under: as itself, renamed, computed, from inside another
  // query, under a name that looks harmless, and beside a table of the same name.
  const people: [string, string][] = [
    ["the column itself", "select id, email as x from {p}public.users"],
    ["under its own name", "select id, email from {p}public.users"],
    ["named like its table", "select id, email as users from {p}public.users"],
    ["computed", "select id, lower(email) as x from {p}public.users"],
    ["aggregated", "select account_id as id, max(email) as x from {p}public.users group by account_id"],
    ["from inside another query", "select id, y as x from (select id, email as y from {p}public.users) t"],
    ["from a named query", "with u as (select id, email as y from {p}public.users) select id, y as x from u"],
    [
      "from a query named like the outer one",
      "with __d as (select id, email as x from {p}public.users) select id, x from __d",
    ],
    ["every column", "select t.* from (select * from {p}public.users) t"],
    ["joined", "select a.id, u.full_name as x from {p}public.accounts a join {p}public.users u on u.account_id = a.id"],
    [
      "beside a plain one",
      "select id, name as x from {p}public.accounts union all select id, email from {p}public.users",
    ],
    ...(dialect === "postgres"
      ? ([
          ["the whole row", "select id, to_jsonb(users)::text as x from {p}public.users"],
          ["the whole row by its alias", "select u.id, (u)::text as x from {p}public.users u"],
          ["a field of the row", "select u.id, (u).email as x from {p}public.users u"],
        ] as [string, string][])
      : []),
  ];
  it.skipIf(!UP[dialect]).each(people)("never returns a personal column: %s", async (_how, sql) => {
    const name = /under its own name|every column/.test(_how) ? "email" : /like its table/.test(_how) ? "users" : "x";
    const r = await everyWay(sql, [
      { name: "id", type: "number" },
      { name, type: "string" },
    ]);
    expect(r.probe.ok).toBe(false);
    for (const answer of [r.rows, r.measured]) {
      expect(answer.status).toBe("failed");
      expect(answer.error?.kind).toBe("personal_data");
    }
    expect(JSON.stringify(r)).not.toMatch(/@/);
  });
});
