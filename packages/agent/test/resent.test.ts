// A conversation sent again, through the real provider: a follow-up's request starts with the last one of the run
// before it, byte for byte, so the prompt cache holds and Claude's thinking still belongs where it is. When something
// before that thinking did change, the thinking is left out and the question is answered, never refused.
import {
  checkDefinitions,
  dashboards,
  demoPack,
  installDefinitions,
  listDefinitions,
  submitQuestion,
  verifyDefinitions,
} from "@opendash/core";
import { type LearnedSource, learnedSource } from "@opendash/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AgentDeps, runAttempt } from "../src";
import { claude, type Reply, type Sent } from "./helpers/claude";

const MODEL = "claude-sonnet-5-5";
const NOW = new Date("2026-10-10T12:00:00Z");
let s: LearnedSource;
let dashboardId = "";

const actor = () => ({ orgId: s.orgId, userId: s.userId });
const definition = (title: string) => ({
  version: 2,
  title,
  filters: {},
  queries: {
    q_count: { source: { connection: s.connectionId, dataset: "accounts" }, measures: { accounts: ["count"] } },
  },
});
const save = (title: string) =>
  s.tenant(async (tx) => {
    const copy = await dashboards.workingCopy(tx, actor(), dashboardId);
    const saved = await dashboards.saveDraft(tx, actor(), dashboardId, {
      definition: definition(title),
      baseVersion: copy?.baseVersion ?? 0,
    });
    expect(saved).toMatchObject({ ok: true });
  });

beforeAll(async () => {
  s = await learnedSource();
  await s.tenant((tx) =>
    installDefinitions(tx, actor(), s.connectionId, demoPack("postgres"), { status: "proposed", source: "pack" }),
  );
  await checkDefinitions(s.deps, { orgId: s.orgId, connectionId: s.connectionId }, { now: NOW });
  const list = await s.tenant((tx) => listDefinitions(tx, s.orgId, { connectionId: s.connectionId }));
  await s.tenant((tx) =>
    verifyDefinitions(
      tx,
      actor(),
      list.map((d) => d.id),
    ),
  );
  dashboardId = await s.tenant((tx) => dashboards.createDashboard(tx, actor(), { title: "Accounts" }));
  await save("Accounts");
}, 300_000);
afterAll(async () => {
  await s?.close();
});

const ask = (text: string, more: { threadId?: string; attachments?: { kind: "dashboard"; id: string }[] } = {}) =>
  submitQuestion(
    { withTenant: s.deps.withTenant, boss: null },
    { orgId: s.orgId, userId: s.userId, connectionId: s.connectionId, text, channel: "web", model: MODEL, ...more },
  );

/** One run answered from a script; what Claude was sent, and how it ended. */
async function answer(runId: string, script: (Reply | ((sent: Sent) => Reply))[], model = MODEL) {
  const it = claude(model, script);
  const deps: AgentDeps = {
    withTenant: s.deps.withTenant,
    secrets: s.secrets,
    edition: "community",
    model: async () => ({
      model: it.model,
      provider: "opendash",
      route: "anthropic",
      ...it.options,
      keySource: "deployment",
    }),
    now: () => NOW,
  };
  const result = await runAttempt(deps, { orgId: s.orgId, runId }, { workerId: "test" });
  return { sent: it.sent, refusals: it.refusals, status: result?.status };
}

const looked: Reply = {
  think: "I should look at the accounts first.",
  // A call's own order of keys, and a result with many: both come back from the database in another.
  call: [
    "sql_query",
    { title: "Accounts by country", sql: "select country, count(*) as accounts from accounts group by 1" },
  ],
};
const said = (markdown: string): Reply => ({
  think: "That's enough to answer.",
  call: ["answer", { status: "answered", markdown, interpretation: [], caveats: [] }],
});

const thoughts = (sent?: Sent) => (sent?.messages ?? []).flatMap((m) => m.content.filter((b) => b.type === "thinking"));

/** That `next` starts with everything `last` sent, byte for byte. */
function startsWith(next: Sent | undefined, last: Sent | undefined) {
  expect(JSON.stringify(next?.system)).toBe(JSON.stringify(last?.system));
  expect(JSON.stringify(next?.tools)).toBe(JSON.stringify(last?.tools));
  const had = last?.messages ?? [];
  expect(had.length).toBeGreaterThan(2);
  expect(JSON.stringify(next?.messages.slice(0, had.length))).toBe(JSON.stringify(had));
}

describe("a follow-up", () => {
  it("sends the conversation before it exactly as it was, thinking included", async () => {
    const q1 = await ask("Which countries are our accounts in?");
    const first = await answer(q1.runId, [looked, said("They're spread over several countries.")]);
    expect(first).toMatchObject({ status: "succeeded", refusals: [] });
    const q2 = await ask("And the newest ones?", { threadId: q1.threadId });
    const second = await answer(q2.runId, [looked, said("The same ones.")]);
    expect(second).toMatchObject({ status: "succeeded", refusals: [] });
    startsWith(second.sent[0], first.sent.at(-1));
    expect(thoughts(second.sent[0])).toHaveLength(2);
    // Within a run too: each step sends what the last one did, and more.
    startsWith(second.sent[1], second.sent[0]);
  });

  it.each(["claude-sonnet-5-6", "claude-opus-5-6"])(
    "does so on %s, whose thinking comes late or without a word",
    async (model) => {
      const q1 = await ask("Which countries are our accounts in?");
      const first = await answer(q1.runId, [{ ...looked, think: "" }, said("Several.")], model);
      expect(first).toMatchObject({ status: "succeeded", refusals: [] });
      const q2 = await ask("And the newest ones?", { threadId: q1.threadId });
      const second = await answer(q2.runId, [looked, said("The same ones.")], model);
      expect(second).toMatchObject({ status: "succeeded", refusals: [] });
      startsWith(second.sent[0], first.sent.at(-1));
      expect(thoughts(second.sent[0]).map((b) => b.thinking)).toEqual(["", "That's enough to answer."]);
    },
  );

  it("does so after a call whose input was no object at all", async () => {
    const q1 = await ask("How many accounts are there?");
    const first = await answer(q1.runId, [{ call: ["sql_query", 42] }, looked, said("A few hundred.")]);
    expect(first).toMatchObject({ status: "succeeded", refusals: [] });
    const q2 = await ask("And last year?", { threadId: q1.threadId });
    const second = await answer(q2.runId, [said("Fewer.")]);
    expect(second).toMatchObject({ status: "succeeded", refusals: [] });
    startsWith(second.sent[0], first.sent.at(-1));
  });

  it("does so with an App attached that was changed since: it's told as it was, then as it is", async () => {
    const attachments = [{ kind: "dashboard" as const, id: dashboardId }];
    const q1 = await ask("What does this show?", { attachments });
    const first = await answer(q1.runId, [looked, said("How many accounts there are.")]);
    expect(first).toMatchObject({ status: "succeeded", refusals: [] });
    await save("Accounts by country");
    const q2 = await ask("And now?", { threadId: q1.threadId, attachments });
    const second = await answer(q2.runId, [said("The same, by country.")]);
    expect(second).toMatchObject({ status: "succeeded", refusals: [] });
    startsWith(second.sent[0], first.sent.at(-1));
    const asked = (text: string) =>
      JSON.stringify(second.sent[0]?.messages.find((m) => JSON.stringify(m.content).includes(text))?.content);
    expect(asked("What does this show?")).toContain('attached dashboard: Accounts\\"');
    expect(asked("And now?")).toContain("attached dashboard: Accounts by country");
    expect(JSON.stringify(second.sent[0]?.system)).not.toContain("attached dashboard");
  });

  it("leaves out the thinking from before something it's told first changed, and keeps all that was said", async () => {
    const q1 = await ask("How many accounts are there?");
    await answer(q1.runId, [looked, said("Several.")]);
    await s.t.owner`update app.connection set name = name || ' (new)' where id = ${s.connectionId}`;
    const q2 = await ask("Are you sure?", { threadId: q1.threadId });
    const second = await answer(q2.runId, [looked, looked, said("Yes.")]);
    // Refused by nobody, and what it thinks from here on is kept.
    expect(second).toMatchObject({ status: "succeeded", refusals: [] });
    expect(second.sent.map((r) => thoughts(r).length)).toEqual([0, 1, 2]);
    const calls = (second.sent[0]?.messages ?? []).flatMap((m) => m.content.filter((b) => b.type === "tool_use"));
    expect(calls.map((c) => c.name)).toEqual(["sql_query", "answer"]);
    // Changed back: what was thought then holds again, and what was thought meanwhile doesn't.
    await s.t.owner`update app.connection set name = replace(name, ' (new)', '') where id = ${s.connectionId}`;
    const q3 = await ask("And now?", { threadId: q1.threadId });
    const third = await answer(q3.runId, [said("Still yes.")]);
    expect(third).toMatchObject({ status: "succeeded", refusals: [] });
    expect(thoughts(third.sent[0])).toHaveLength(2);
  });
});
