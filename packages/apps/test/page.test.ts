// A free page's check: /index.html with its stylesheets and scripts, read apart and bundled, held to the manifest.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renewalsModule } from "../scripts/build-examples";
import { checkParts, previewParts } from "../src/check/check";
import { readPage } from "../src/check/page";
import { RENEWALS_FILES, renewalsManifest, supportDeskManifest } from "../src/examples";

const definition = supportDeskManifest("0190a000-0000-7000-8000-000000000001");
const html = `<!doctype html>
<html lang="en">
<head>
  <title>Desk</title>
  <meta name="viewport" content="width=device-width">
  <link rel="stylesheet" href="styles.css">
  <style>h1 { font-size: 40px }</style>
</head>
<body class="desk" style="margin: 0">
  <h1 class="text-accent">Tickets</h1>
  <!-- the queue -->
  <ul id="queue"></ul>
  <script src="./app.js"></script>
  <script>
    document.querySelector("h1").addEventListener("click", () => {});
  </script>
</body>
</html>`;
const files = {
  "/index.html": html,
  "/styles.css": "body { background: #fdf6e3 }",
  "/app.js": `import { row } from "./lib/row.js";
opendash.query("q_queue", (q) => {
  document.querySelector("#queue").innerHTML = opendash.html\`\${q.rows.map(row)}\`;
  if (q.work) q.work.of(1);
});`,
  "/lib/row.js": "export const row = (r) => opendash.html`<li>${r.status}</li>`;",
};
const said = async (over: Record<string, string>) => {
  const r = await checkParts({ files: { ...files, ...over }, definition });
  return [...r.errors, ...r.rules].map((e) => `${e.file ?? ""}:${e.line ?? ""} ${e.message}`).join("\n");
};

describe("a free page", () => {
  it("builds from plain HTML, CSS and JavaScript, with Tailwind for the classes it uses", async () => {
    const r = await checkParts({ files, definition });
    expect([...r.errors, ...r.rules]).toEqual([]);
    for (const has of ["registerPage", "#fdf6e3", "font-size: 40px", "var(--accent)"]) expect(r.bundle).toContain(has);
    expect(await previewParts(files)).not.toBeNull();
  });

  it("reads the page apart: its body, its styles, its scripts in order, each element with its line", () => {
    const page = readPage(files);
    expect(page.body).toEqual({ className: "desk", style: "margin: 0" });
    expect(page.scripts).toEqual(["/app.js", "/index.html.2.js"]);
    expect(page.css.trim()).toBe("h1 { font-size: 40px }");
    expect(page.html).toContain('data-od-src="/index.html:10:3"');
    expect(page.html).not.toMatch(/<script|<style|<link|<!--|<title/);
  });

  it("says what a page can't hold, where, and what to write instead", async () => {
    const out = await said({
      "/index.html": `<body>
<a href="#x">Go</a>
<form></form>
<button onclick="go()">Go</button>
<img src="https://x.test/a.png">
<script src="https://cdn.x.test/d3.js"></script>
<link rel="stylesheet" href="https://fonts.x.test/css">
<p>We made $2,005 this month</p>
<script src="missing.js"></script>
</body>`,
    });
    expect(out).toMatch(/index\.html:2 <a> isn't available in an App\. An App has no links/);
    expect(out).toMatch(/index\.html:3 <form> isn't available/);
    expect(out).toMatch(/index\.html:4 onclick="…" doesn't run in an App/);
    expect(out).toMatch(/index\.html:5 src="https:\/\/x\.test\/a\.png" won't load/);
    expect(out).toMatch(/index\.html:6 No script loads from outside .*opendash\.chart/);
    expect(out).toMatch(/index\.html:7 https:\/\/fonts\.x\.test\/css won't load\. Geist and Geist Mono/);
    expect(out).toMatch(/index\.html:8 A figure in fixed text \(“We made \$2,005/);
    expect(out).toMatch(/index\.html:9 There's no file \/missing\.js/);
  });

  it("holds its script to the manifest and the frame's rules, said on the page's own lines", async () => {
    expect(await said({ "/app.js": 'opendash.query("q_nope", () => {});' })).toMatch(
      /\/app\.js:1 There's no query q_nope in the manifest\. It has: q_queue/,
    );
    expect(await said({ "/app.js": 'opendash.filter("f_nope");' })).toMatch(/There's no filter f_nope/);
    // The team's work read from a query that declares none: a panel once said so only after a ticket was taken.
    const work = /reads the team's work from q_open, which declares none/;
    expect(await said({ "/app.js": 'opendash.query("q_open", (q) => { q.work.of(1); });' })).toMatch(work);
    expect(await said({ "/app.js": 'opendash.query("q_open", ({ rows, work }) => {});' })).toMatch(work);
    expect(await said({ "/app.js": 'function draw(q) { q.work.of(1); }\nopendash.query("q_open", draw);' })).toMatch(
      work,
    );
    // A condition the server doesn't take: pressing a month once changed a list's heading and never its rows.
    const ask = (where: string) =>
      said({
        "/app.js": `const q = opendash.query("q_queue", () => {});\nconst by = (m, op) => q.ask({ page: 0, where: ${where} });`,
      });
    expect(await ask('[["month", "==", m]]')).toMatch(/\/app\.js:2 "==" isn't a condition a query takes: write "="/);
    expect(await ask('m ? [["month", "before", m]] : []')).toMatch(/"before" isn't a condition .*one of "=", "in"/);
    expect(await ask('m ? [["month", "=", m], ["plan", "in", ["eq", "like"]], ["x", op, 1]] : []')).toBe("");
    const inline = html.replace('document.querySelector("h1")', 'fetch("https://x.test"); location');
    const out = await said({ "/index.html": inline });
    expect(out).toMatch(/\/index\.html:15 fetch\(\) isn't allowed: an App reads data only through opendash\.query/);
    expect(out).toMatch(/\/index\.html:15 “location” isn't allowed/);
    expect(await said({ "/app.js": "document.body.innerHTML = `<b style='width:50%'>$4,200</b>`;" })).toMatch(
      /\/app\.js:1 A figure in fixed text \(“\$4”\)/,
    );
    expect(await said({ "/app.js": "document.body.innerHTML = `<b style='width:50%'>Hello</b>`;" })).toBe("");
  });

  it("is one page: HTML or React, never both, and one HTML file", async () => {
    expect(await said({ "/App.tsx": "export default () => null;" })).toMatch(/one page: \/index\.html or \/App\.tsx/);
    expect(await said({ "/other.html": "<p>Hi</p>" })).toMatch(/one HTML file, \/index\.html/);
    // A React App keeps its own rules.
    const react = await checkParts({
      files: { "/App.tsx": "export default function App() { document.body.innerHTML = 'x'; return null; }" },
      definition,
    });
    expect(react.rules.map((r) => r.message).join("\n")).toMatch(/“document” isn't allowed/);
  });

  it("holds a React App's useWork to the queries that declare work", async () => {
    const app = (id: string) => ({
      "/App.tsx": `import { useQuery, useWork } from "@opendash/app";
export default function App() { const q = useQuery("${id}"); const w = useWork(q); return <p>{w.status}</p>; }`,
    });
    expect((await checkParts({ files: app("q_queue"), definition })).errors).toEqual([]);
    expect((await checkParts({ files: app("q_open"), definition })).errors.map((e) => e.message).join("\n")).toMatch(
      /this query declares no "work" in the manifest/,
    );
  });

  it("says so when a page never loads the script written for it", () => {
    const said = readPage({ "/index.html": "<h1>Tickets</h1>", "/app.js": "opendash.query('q_queue', () => {});" });
    expect(said.problems.map((p) => p.message)).toEqual([
      'The page runs none of its scripts: <script src="app.js"></script> goes at the end of its <body>.',
    ]);
    expect(readPage({ "/index.html": "<h1>Tickets</h1>" }).problems).toEqual([]);
  });

  it("the example the analyst reads passes its own check, and is the one in the folder", async () => {
    const own = renewalsManifest("0190a000-0000-7000-8000-000000000001");
    const r = await checkParts({ files: RENEWALS_FILES, definition: own });
    expect([...r.errors, ...r.rules]).toEqual([]);
    const kept = readFileSync(new URL("../src/examples/renewals.generated.ts", import.meta.url), "utf8");
    expect(kept, "run pnpm --filter @opendash/apps build:runtime").toBe(renewalsModule());
  });
});
