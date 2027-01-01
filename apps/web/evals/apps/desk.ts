import { checkParts, describeProblems } from "@opendash/apps/build";
import { checkDefinition, type Definition } from "@opendash/apps/dashboard";
import { bundlePath, frameDocument, runtimePath, scriptHeaders } from "@opendash/apps/frame";
import { DASHBOARD_TOOLS, FRAME_METHODS, HOST_METHODS, type Probed, type WorkState } from "@opendash/apps/protocol";
import { RUNTIME_HASH, RUNTIME_JS } from "@opendash/apps/runtime-bundle";
import type { Frame, Page } from "@playwright/test";
import { answer, catalogs, manifest } from "./tickets";

const HOST = "http://localhost:3999";
const FRAMES = "http://127.0.0.1:3999";
const ME = "0190a000-0000-7000-8000-00000000000a";
export const PEOPLE = [
  { id: ME, name: "Maya" },
  { id: "0190a000-0000-7000-8000-00000000000b", name: "Bob" },
];

export interface Desk {
  page: Page;
  frame: Frame;
  /** The changes the page's code asked to keep, as the server would hear them. */
  saved: { section: string; set: Record<string, unknown> }[];
  /** The texts the page's code asked to have copied. */
  copied: string[];
  /** Someone else changes a record, which this page hasn't heard of. */
  other(key: string, to: Partial<WorkState["work"][number]>): void;
  /** Everything else the frame said, by method. */
  said(method: string): Promise<unknown[]>;
  /** What the render check finds at this width, with its picture; of the screen those buttons open, given `press`. */
  probe(press?: string[]): Promise<Probed>;
}

/** An App open in its real frame, on a page that answers its queries from fixed rows and keeps its work in memory. */
export async function openApp(
  page: Page,
  files: Record<string, string>,
  opts: {
    width?: number;
    canWork?: boolean;
    definition?: Definition;
    /** Work kept before it opens, by dataset and record. */
    had?: Record<string, Record<string, Partial<WorkState["work"][number]>>>;
    /** What the source says, for an App on other data than the desk's; a text is why it failed. */
    answers?: (ask: { query: string; record?: string | number; search?: string }) => ReturnType<typeof answer> | string;
    /** Handed over as soon as it's loaded, its answers still to come (or never, when one fails). */
    early?: boolean;
    /** How long the source takes to answer a query, in ms. */
    slowQuery?: (query: string) => number;
    /** Why the server won't keep a change, when it won't. */
    refuse?: (set: Record<string, unknown>) => string | null;
    /** How long the server takes to answer a change, in ms. */
    slow?: (set: Record<string, unknown>) => number;
  } = {},
): Promise<Desk> {
  const definition = opts.definition ?? manifest;
  const checked = checkDefinition(definition);
  if (!checked.ok) throw new Error(checked.problems.join("\n"));
  const built = await checkParts({ files, definition, catalogs });
  if (!built.ok || !built.bundle || !built.bundleHash) throw new Error(describeProblems(built, files));
  const { bundle, bundleHash } = built;
  const width = opts.width ?? 1280;
  const saved: Desk["saved"] = [];
  const copied: string[] = [];
  type Kept = WorkState["work"][number];
  const work = new Map<string, Map<string, Kept>>();
  let changes = 0;
  const change = (dataset: string, key: string, to: Partial<Kept>) => {
    const kept = work.get(dataset) ?? new Map<string, Kept>();
    work.set(dataset, kept);
    const had = kept.get(key) ?? { key, ownerId: null, status: null, note: null, followUp: null };
    const updatedAt = new Date(Date.UTC(2026, 9, 7, 8, 0, changes++)).toISOString();
    kept.set(key, { ...had, ...to, key, updatedBy: ME, updatedAt });
  };
  for (const [dataset, records] of Object.entries(opts.had ?? {}))
    for (const [key, to] of Object.entries(records)) change(dataset, key, to);
  // One reader, answered one at a time, as the worker does.
  await page.exposeFunction("__answer", async (name: string, a: Record<string, unknown>) => {
    if (name === DASHBOARD_TOOLS.query) {
      const waits = (a.requests as { query: string }[]).map((r) => opts.slowQuery?.(r.query) ?? 0);
      if (Math.max(...waits) > 0) await new Promise((r) => setTimeout(r, Math.max(...waits)));
      return (a.requests as { id: string; query: string; record?: string | number; search?: string }[]).map((r) => {
        const got = (opts.answers ?? answer)(r);
        if (typeof got === "string") return { id: r.id, status: "failed", error: got };
        return { id: r.id, status: "ok", result: { requestId: r.id, ...got } };
      });
    }
    if (name === DASHBOARD_TOOLS.copy) copied.push(String(a.text));
    if (name !== DASHBOARD_TOOLS.work) return null;
    const set = a.set as (Record<string, string | null> & { key: string }) | undefined;
    const dataset = definition.queries[String(a.section)]?.source.dataset ?? "";
    const refused = set && opts.refuse?.(set);
    if (refused) return { refused };
    if (set) {
      saved.push({ section: String(a.section), set });
      change(dataset, set.key, set);
    }
    // At most 200 records a read, as the server answers.
    const keys = new Set([...(a.keys as string[]), ...(set ? [set.key] : [])].slice(0, 200));
    const canWork = opts.canWork ?? true;
    const now = [...(work.get(dataset)?.values() ?? [])].filter((w) => keys.has(w.key));
    if (set && opts.slow) await new Promise((r) => setTimeout(r, opts.slow?.(set)));
    return {
      work: now,
      people: PEOPLE,
      canWork,
      me: canWork ? ME : null,
    } satisfies WorkState;
  });
  const doc = frameDocument({
    framesOrigin: FRAMES,
    hostOrigin: HOST,
    runtimeHash: RUNTIME_HASH,
    bundleHash,
    title: definition.title,
  });
  const draw = {
    revision: "rev-1",
    definition,
    state: {},
    reads: Object.fromEntries(
      Object.keys(definition.queries).map((q) => [
        q,
        { source: "Warehouse", dataset: "Tickets", provenance: "verified" },
      ]),
    ),
  };
  await page.route(`${FRAMES}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === runtimePath(RUNTIME_HASH)) return route.fulfill({ headers: scriptHeaders, body: RUNTIME_JS });
    if (path === bundlePath(bundleHash)) return route.fulfill({ headers: scriptHeaders, body: bundle });
    return path === "/frame" ? route.fulfill({ headers: doc.headers, body: doc.html }) : route.abort();
  });
  await page.route(`${HOST}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><style>body{margin:0}iframe{border:0;display:block;width:${width}px;height:900px}</style>
<iframe sandbox="allow-scripts" src="${FRAMES}/frame"></iframe><script>
window.said = [];
const w = () => document.querySelector("iframe").contentWindow;
addEventListener("message", async (e) => {
  const m = e.data;
  if (e.source !== w() || !m || m.jsonrpc !== "2.0") return;
  if (m.method === "${FRAME_METHODS.call}") {
    const result = await window.__answer(m.params.name, m.params.arguments);
    const said = result?.refused ? { error: { message: result.refused } } : { result };
    return w().postMessage({ jsonrpc: "2.0", id: m.id, ...said }, "*");
  }
  window.said.push(m);
  if (m.method === "${FRAME_METHODS.mark}" && m.params.name === "loaded")
    w().postMessage({ jsonrpc: "2.0", method: "${HOST_METHODS.dashboard}", params: ${JSON.stringify(draw)} }, "*");
});
</script>`,
    }),
  );
  await page.setViewportSize({ width: Math.max(width, 600), height: 900 });
  await page.goto(`${HOST}/`);
  await page.waitForFunction(
    ([marks, name]) =>
      (window as never as { said: { method: string; params: { name?: string } }[] }).said.some(
        (m) => m.method === marks && m.params.name === name,
      ),
    [FRAME_METHODS.mark, opts.early ? "loaded" : "answers"] as const,
  );
  const frame = page.frames().find((f) => f.url().startsWith(FRAMES));
  if (!frame) throw new Error("The frame isn't there.");
  const said = (method: string) =>
    page.evaluate(
      (x) =>
        (window as never as { said: { method: string; params: unknown }[] }).said
          .filter((m) => m.method === x)
          .map((m) => m.params),
      method,
    );
  return {
    page,
    frame,
    saved,
    copied,
    other: (key, to) => {
      for (const [dataset, records] of work) if (records.has(key)) change(dataset, key, to);
    },
    said,
    async probe(press = []) {
      const before = (await said(FRAME_METHODS.probed)).length;
      await page.evaluate(
        ([method, press]) =>
          document
            .querySelector("iframe")
            ?.contentWindow?.postMessage({ jsonrpc: "2.0", method, params: { press } }, "*"),
        [HOST_METHODS.probe, press] as const,
      );
      await page.waitForFunction(
        ([method, n]) =>
          (window as never as { said: { method: string }[] }).said.filter((m) => m.method === method).length >
          (n as number),
        [FRAME_METHODS.probed, before] as const,
      );
      return (await said(FRAME_METHODS.probed)).at(-1) as Probed;
    },
  };
}
