// A query's rows are typed by what their columns hold, so everyday code compiles as anyone would write it and a value
// used as something it isn't is said before the App is saved.
import { describe, expect, it } from "vitest";
import { checkParts, describeProblems } from "../src/check/check";
import type { Catalog } from "../src/protocol";
import { proof, SOURCE } from "./fixtures/proof";

const catalogs: Record<string, Catalog> = {
  [SOURCE]: {
    accounts: {
      title: "Accounts",
      key: "id",
      columns: {
        id: { kind: "number" },
        name: { kind: "text" },
        plan: { kind: "text" },
        mrr: { kind: "number" },
        created_at: { kind: "date" },
        started_at: { kind: "date" },
      },
      measures: { total_mrr: {} },
    },
  },
};

const check = async (body: string, given: Record<string, Catalog> | undefined = catalogs) =>
  checkParts({
    files: {
      "/App.tsx": `import { format, useQuery } from "@opendash/app";
export default function App() {
  const q = useQuery("q_accounts");
  const m = useQuery("q_new");
${body}
}`,
    },
    definition: proof(),
    ...(given ? { catalogs: given } : {}),
  });

describe("a row's types", () => {
  it.each([
    ["a comparison", "return <ul>{q.rows.filter((r) => r.mrr > 0).map((r) => <li key={r.id}>{r.name}</li>)}</ul>;"],
    ["a sort", "const top = [...q.rows].sort((a, b) => b.mrr - a.mrr); return <p>{top[0]?.name}</p>;"],
    ["a sum", 'const all = q.rows.reduce((n, r) => n + r.mrr, 0); return <p>{format(all, "money")}</p>;'],
    ["a guard", "return <p>{q.rows.map((r) => (r.mrr === null ? 0 : r.mrr ?? 0)).length}</p>;"],
    [
      "the period before",
      'const p = useQuery("q_mrr").previous; return <p>{(p?.rows ?? []).filter((r) => r.mrr > 0).length}</p>;',
    ],
    ["text with a fallback", 'return <p>{(q.rows[0]?.plan ?? "None").toUpperCase()}</p>;'],
    [
      "a grouping",
      'const by = new Map<string, number>(); for (const r of q.rows) by.set(r.plan ?? "", (by.get(r.plan ?? "") ?? 0) + r.mrr); return <p>{by.size}</p>;',
    ],
    ["a date", 'return <p>{m.rows.map((r) => (r.created_at_month ?? "").slice(0, 7)).join(" ")}</p>;'],
    ["a column", 'return <p>{Array.from(q.col("mrr")).filter((v) => v > 0).length}</p>;'],
    [
      "a component of its own",
      "const Bar = ({ value }: { value: number }) => <i style={{ width: `${value}%` }} />; return <Bar value={q.rows[0]?.mrr ?? 0} />;",
    ],
  ])("takes %s", async (_what, body) => {
    expect(describeProblems(await check(body))).toBe("");
  });

  it.each([
    ["a number written with a method null hasn't", "return <p>{q.rows[0]?.mrr.toFixed(1)}</p>;", /never|callable/],
    ["one written in powers of ten", "return <p>{q.rows[0]?.mrr.toExponential(2)}</p>;", /never|callable/],
    ["a column the period before hasn't", 'return <p>{useQuery("q_mrr").previous?.rows[0]?.seats}</p>;', /seats/],
    ["text used as a number", "return <p>{q.rows.filter((r) => r.name > 0).length}</p>;", /string/],
    ["text that may be missing", "return <p>{q.rows[0]!.plan.toUpperCase()}</p>;", /null/],
    ["a column the query doesn't return", "return <p>{q.rows[0]?.seats}</p>;", /seats/],
  ])("says %s", async (_what, body, why) => {
    const r = await check(body);
    expect(r.ok).toBe(false);
    expect(describeProblems(r)).toMatch(why);
  });

  it("takes only the dataset's own key as never missing, whatever column a query is keyed by", async () => {
    const d = proof();
    const accounts = d.queries.q_accounts as { key?: string };
    accounts.key = "plan";
    const files = {
      "/App.tsx": `import { useQuery } from "@opendash/app";
export default function App() { return <p>{useQuery("q_accounts").rows[0]?.plan.toUpperCase()}</p>; }`,
    };
    expect(describeProblems(await checkParts({ files, definition: d, catalogs }))).toMatch(/null/);
  });

  it("names the columns when nothing says what they hold", async () => {
    const r = await check("return <p>{q.rows[0]?.seats}</p>;", {});
    expect(describeProblems(r)).toMatch(/seats/);
    expect(describeProblems(await check("return <p>{String(q.rows[0]?.mrr)}</p>;", {}))).toBe("");
  });
});
