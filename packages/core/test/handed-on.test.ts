// A personal column handed on by something that isn't a select list (a VALUES row, a function in FROM, an alias's column
// names, an alias written in WHERE), under a harmless name and computed, so the server reports no source for it.
import { clickhouseAvailable, mysqlAvailable } from "@opendash/evals/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runQuery } from "../src";
import { type LearnedSource, learnedSource } from "./helpers/learned-source";

const UP = { postgres: true, clickhouse: await clickhouseAvailable(), mysql: await mysqlAvailable() };

const WAYS: Record<"postgres" | "clickhouse" | "mysql", [string, string][]> = {
  postgres: [
    ["a row of values beside it", "select u.id, v.x from {p}public.users u, lateral (values (u.email)) v(x)"],
    [
      "a joined row of values",
      "select u.id, v.email from {p}public.users u cross join lateral (values (u.email)) v(email)",
    ],
    ["values without a from", "select u.id, (values (u.email)) as x from {p}public.users u"],
    ["values in an array", "select u.id, array(values (u.email)) as x from {p}public.users u"],
    ["a function in from", "select u.id, e.x from {p}public.users u, lateral unnest(array[u.email]) e(x)"],
    [
      "a function split into letters",
      "select u.id, e.x from {p}public.users u, lateral string_to_table(u.email, '@') e(x)",
    ],
    ["rows from functions", "select u.id, e.x from {p}public.users u, lateral rows from (unnest(array[u.email])) e(x)"],
    [
      "the whole row through a function",
      "select u.id, e.value as x from {p}public.users u, lateral jsonb_each_text(to_jsonb(u)) e",
    ],
    ["the whole row in values", "select u.id, v.r::text as x from {p}public.users u, lateral (values (u)) v(r)"],
    [
      "a table's columns renamed",
      "select u.a, lower(u.e || '') as x from (select * from {p}public.users) u(a, b, c, d, e, f)",
    ],
    [
      "a table's columns renamed in place",
      "select u.a, concat(u.b, u.c, u.d, u.e) as x from {p}public.users u(a, b, c, d, e)",
    ],
    [
      "a join's columns renamed",
      "select j.a, concat(j.b, j.c, j.d, j.e) as x from ({p}public.users u cross join (select 1 as one) o) j(a, b, c, d, e)",
    ],
    [
      "a count's own values",
      "select u.id, count(*) filter (where true) as n, max(v.x) as x from {p}public.users u, lateral (values (u.email)) v(x) group by u.id",
    ],
    ["a window's order", "select id, first_value(email) over (order by id) as x from {p}public.users"],
    [
      "every column of the query around it",
      "select u.id, concat(s.a, s.b, s.c, s.d) as x from {p}public.users u, lateral (select u.*) s(a, b, c, d)",
    ],
    [
      "the row of the query around it, as text",
      "select u.id, s.x || '' as x from {p}public.users u, lateral (select (u.*)::text) s(x)",
    ],
    ["a sampled table's row", "select u.id, (u.*)::text as x from {p}public.users u tablesample bernoulli (100)"],
    ["every column of a join", "select (j.*)::text as x from ({p}public.users u cross join (select 1 as one) o) j"],
    [
      "the columns a join matches on",
      "select lower(k.email) as x from {p}public.users u join {p}public.users v using (email) as k",
    ],
    [
      "a join's row through a function",
      "select e.value as x from ({p}public.users u cross join (select 1 as one) o) j, lateral jsonb_each_text(to_jsonb(j)) e",
    ],
    [
      "values in a named query",
      "with v(x) as (select w.x from {p}public.users u, lateral (values (u.email)) w(x)) select x from v",
    ],
    [
      "values beside values",
      "select v.x from {p}public.users u, lateral (values ('a') union all values (u.email)) v(x)",
    ],
    [
      "a name a join's alias hides",
      "select u.id, concat(s.a, s.b, s.c, s.d) as x from {p}public.users u, lateral (select u.* from ({p}public.plans u cross join (select 1 as one) o) j) s(a, b, c, d)",
    ],
    [
      "a table named with its schema, under another's alias",
      "select concat(s.a, s.b, s.c, s.d) as x from {p}public.users, lateral (select public.users.* from {p}public.plans users) s(a, b, c, d)",
    ],
    [
      "json made into a table",
      "select u.id, j.x from {p}public.users u, lateral json_table(jsonb_build_array(u.email), '$[*]' columns (x text path '$')) j",
    ],
    [
      "xml made into a table",
      "select u.id, j.x from {p}public.users u, lateral xmltable('/a' passing xmlelement(name a, u.email) columns x text path '.') j",
    ],
  ],
  clickhouse: [
    ["an array joined", "select id, x from {p}public.users array join [email] as x"],
    [
      "several arrays joined",
      "select id, y as x from {p}public.users array join [id] as n, mapKeys(map(lower(email), 1)) as y",
    ],
    [
      "an array joined from a query",
      "select id, x from (select id, [email] as list from {p}public.users) array join list as x",
    ],
    [
      "an array joined under its own name",
      "select id, list as x from (select id, [email] as list from {p}public.users) array join list",
    ],
    [
      "a joined query's array",
      "select a.id, x from {p}public.accounts a join (select account_id, [email] as list from {p}public.users) u on u.account_id = a.id array join u.list as x",
    ],
    [
      "an array joined twice",
      "select id, y as x from (select id, x from {p}public.users array join [email] as x) array join [x] as y",
    ],
    [
      "a column a join matches on",
      "select lower(email) as x from {p}public.users u join {p}public.users v using (email)",
    ],
    ["an array joined in the list", "select id, arrayJoin([email]) as x from {p}public.users"],
    ["an alias in the where", "select id, x from {p}public.users where (lower(email) as x) != ''"],
    ["a with expression", "with lower(email) as x select id, x from {p}public.users"],
    ["an alias in the order", "select id, x from {p}public.users order by (lower(email) as x)"],
    ["columns by a pattern", "select id, columns('ema.*') from {p}public.users"],
    ["columns by a pattern, applied", "select id, columns('ema.*') apply(lower) from {p}public.users"],
    ["every column, applied", "select * apply(toString) from {p}public.users"],
    ["every column but one", "select * except(id) from {p}public.users"],
    ["every column of a query, applied", "select t.* apply(toString) from (select * from {p}public.users) t"],
    ["a lambda", "select id, arrayMap(y -> lower(y), [email]) as x from {p}public.users"],
    ["a tuple", "select id, tupleElement((id, email), 2) as x from {p}public.users"],
  ],
  mysql: [
    ["a lateral query", "select u.id, v.x from {p}public.users u, lateral (select u.email as x) v"],
    ["a row of values", "select u.id, v.x from {p}public.users u, lateral (values row(u.email)) v(x)"],
    [
      "json made into a table",
      "select u.id, j.x from {p}public.users u, json_table(json_array(u.email), '$[*]' columns (x varchar(200) path '$')) j",
    ],
    [
      "a derived table's columns renamed",
      "select u.a, lower(u.e) as x from (select id, email from {p}public.users) u(a, e)",
    ],
    [
      "every column of the query around it",
      "select u.id, concat(v.email, '') as x from {p}public.users u, lateral (select u.*) v",
    ],
    ["a quoted table's column", "select `u`.`id`, lower(`u`.`email`) as x from {p}public.users `u`"],
    [
      "a join in brackets",
      "select concat(t.email, '') as x from (select * from ({p}public.users u join {p}public.plans p on true)) t",
    ],
    [
      "a join in brackets beside a table",
      "select concat(t.email, '') as x from (select * from (select 1 as one) o join ({p}public.users u join {p}public.plans p on true) on true) t",
    ],
    [
      "two tables in brackets",
      "select concat(t.email, '') as x from (select * from ({p}public.users u, {p}public.plans p)) t",
    ],
    [
      "a quoted name of the query around it",
      "select concat(v.email, '') as x from {p}public.users u, lateral (select `u`.* from {p}public.plans p) v",
    ],
    ["a quoted table's every column", "select `u`.* from {p}public.users `u`"],
    ["a column with its database", "select id, lower({p}public.users.email) as x from {p}public.users"],
  ],
};

/** Reads of the same shapes that return nothing personal: still answered. */
const HARMLESS: Record<"postgres" | "clickhouse" | "mysql", [string, string][]> = {
  postgres: [
    [
      "days made in from",
      "select d::date as day, count(u.id) as n from generate_series('2026-01-01'::date, '2026-01-07'::date, '1 day') d left join {p}public.users u on u.created_at::date = d::date group by 1",
    ],
    [
      "listed values",
      "select v.plan, count(s.id) as n from (values ('starter'), ('growth')) v(plan) left join {p}public.subscriptions s on lower(v.plan) = lower(s.status) group by 1",
    ],
    [
      "values beside a row",
      "select u.id, v.k, v.n from {p}public.users u, lateral (values ('id', u.id), ('account', u.account_id)) v(k, n)",
    ],
    [
      "a condition on personal data",
      "select a.id, count(*) as n from {p}public.accounts a join {p}public.users u on u.account_id = a.id and u.email like '%.com' group by a.id",
    ],
    ["a query with renamed columns", "select t.a, t.b from (select id, account_id from {p}public.users) t(a, b)"],
    [
      "a named query like the table, every column",
      "with users as (select id, account_id from {p}public.users) select * from users",
    ],
    [
      "a query around another's columns",
      "select a.id, s.n from {p}public.accounts a, lateral (select count(*) as n from {p}public.users u where u.account_id = a.id) s",
    ],
    [
      "a count of personal values in from",
      "select u.n from (select count(distinct email) as n from {p}public.users) u",
    ],
  ],
  clickhouse: [
    ["an array joined", "select id, x from {p}public.users array join [id, account_id] as x"],
    [
      "an array joined beside personal data",
      "select id, n from {p}public.users array join [length(toString(id))] as n where email != ''",
    ],
  ],
  mysql: [
    ["every column of a query", "select t.* from (select id, account_id from {p}public.users) t"],
    [
      "a join in brackets, matched on personal data",
      "select a.id, count(*) as n from ({p}public.accounts a join {p}public.users u on u.account_id = a.id and u.email like '%.com') group by a.id",
    ],
    [
      "a lateral count",
      "select a.id, s.n from {p}public.accounts a, lateral (select count(*) as n from {p}public.users u where u.account_id = a.id) s",
    ],
  ],
};

describe.each(["postgres", "clickhouse", "mysql"] as const)("a personal column handed on, on %s", (dialect) => {
  let s: LearnedSource;
  beforeAll(async () => {
    if (UP[dialect]) s = await learnedSource({ dialect });
  }, 300_000);
  afterAll(async () => {
    await s?.close();
  });
  const read = (sql: string) =>
    runQuery(s.deps, {
      orgId: s.orgId,
      connectionId: s.connectionId,
      sql: sql.replaceAll("{p}", s.prefix),
      params: [],
      mode: "execute",
      requester: { type: "dashboard", id: null },
    });
  it.skipIf(!UP[dialect]).each(WAYS[dialect])("is refused: %s", async (_how, sql) => {
    const r = await read(sql);
    expect(JSON.stringify(r.rows ?? [])).not.toMatch(/@/);
    expect(r.status).toBe("failed");
    // MySQL's parser doesn't read some of these at all.
    expect(["personal_data", ...(dialect === "mysql" ? ["syntax"] : [])]).toContain(r.error?.kind);
  });
  it.skipIf(!UP[dialect]).each(HARMLESS[dialect])("still reads: %s", async (_how, sql) => {
    const r = await read(sql);
    expect(r.status, r.error?.message).toBe("succeeded");
  });
});
