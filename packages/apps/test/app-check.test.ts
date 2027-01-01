// An App's files checked as one (apps as code): /App.tsx its entry, its components and stylesheet, Tailwind compiled
// from the classes it uses into the bundle, imports closed to its own files, react and @opendash/app.
import { describe, expect, it } from "vitest";
import { checkParts } from "../src/check/check";
import { candidatesOf, stylesProblems } from "../src/check/css";
import { API_CALLS_FILES, SUPPORT_DESK_FILES, supportDeskManifest } from "../src/examples";
import { proof } from "./fixtures/proof";

const definition = proof;

const files = {
  "/App.tsx": `import { Queue } from "./components/Queue";
export default function App() {
  return <main className="grid gap-4 p-6 @container bg-surface text-foreground"><Queue /></main>;
}`,
  "/components/Queue.tsx": `export function Queue() {
  return <ul className="divide-y divide-border rounded-xl border border-border @lg:grid-cols-[280px_1fr]"><li className="px-3 py-2 text-sm">One</li></ul>;
}`,
  "/styles.css": ".queue { scrollbar-gutter: stable; }",
};

describe("an App's check", () => {
  it("bundles its page with Tailwind for the classes it uses and its own stylesheet inside", async () => {
    const r = await checkParts({ files, definition: definition() });
    expect(r.errors).toEqual([]);
    expect(r.bundle).toContain("registerApp");
    // The classes it uses, in its theme's colours, and its own rule.
    expect(r.bundle).toContain("280px 1fr");
    expect(r.bundle).toContain("var(--surface)");
    expect(r.bundle).toContain("scrollbar-gutter");
    expect(r.bundle).not.toContain(".grid-cols-12");
  });

  it("refuses files an App doesn't have, imports from elsewhere, and a stylesheet that loads things", async () => {
    const odd = await checkParts({
      files: { ...files, "/notes.md": "x", "/my page/Home.tsx": "export default 1;" },
      definition: definition(),
    });
    const said = odd.errors.map((e) => `${e.file} ${e.message}`).join("\n");
    expect(said).toMatch(/\/notes\.md A file is \.tsx, \.ts, \.css/);
    expect(said).toMatch(/\/my page\/Home\.tsx Folder and file names are letters/);
    const imported = await checkParts({
      files: {
        ...files,
        "/App.tsx": `import x from "lodash";\nexport default function App() { return <p>{String(x)}</p>; }`,
      },
      definition: definition(),
    });
    expect(imported.errors.map((e) => e.message).join("\n")).toMatch(/imports its own files, react and @opendash\/app/);
    expect(stylesProblems('@import "https://x.test/a.css";')).toEqual([expect.stringMatching(/imports nothing/)]);
    expect(stylesProblems(".a { background: url(https://x.test/i.png) }")).toEqual([
      expect.stringMatching(/loads nothing from outside/),
    ]);
    expect(stylesProblems(".a { background: url(data:image/png;base64,AAA) }")).toEqual([]);
  });

  it("lets a stylesheet use a drawing on its own page, and nothing that only looks like one", () => {
    for (const ok of [
      ".a { fill: url(#fade); mask: url('#cut-out') }",
      '.a { filter: url( "#soft" ) }',
      `.a { background: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'/>") }`,
      '.a::after { content: "url("; } /* url( is how a picture is named */ .b { color: red }',
      ".a::after { content: 'it\\'s url(https://x.test/i.png)'; }",
    ])
      expect(stylesProblems(ok), ok).toEqual([]);
    for (const no of [
      ".a { fill: url(#fade); background: url(https://x.test/i.png) }",
      ".a { background: url(https://x.test/#fade) }",
      ".a { background: url('//x.test/i.png#fade') }",
      ".a { background: url(#fade/../../i.png) }",
      ".a { background: url(#\\2f x) }",
      ".a { background: url(\\68ttps://x.test) }",
      '.a { background: url("https://x.test/a\'b") }',
      ".a { background: url(/app-frame/r/x/runtime.js) }",
      ".a { background: url() }",
      // Text and comments end where the browser ends them, so nothing after one hides in it.
      '.a::after { content: "x" } .b { background: url(https://x.test/i.png) } .c::after { content: "y" }',
      '/* "a */ .b { background: url(https://x.test/i.png) } /* " */',
      '.a::after { content: "x\n} .b { background: url(https://x.test/i.png) } "',
      '.a::after { content: "x\r} .b { background: url(https://x.test/i.png) } "',
      '.a::after { content: "x\f} .b { background: url(https://x.test/i.png) } "',
    ])
      expect(stylesProblems(no), no).toHaveLength(1);
  });

  it("has an App that stops before its page is there say why, and one that starts say nothing", async () => {
    const run = async (top: string) => {
      const source = `${top}\nexport default function App() { return <main>Hello</main>; }`;
      const r = await checkParts({ files: { "/App.tsx": source }, definition: definition() });
      expect(r.errors).toEqual([]);
      const said: string[] = [];
      const window = {
        __OD_APP__: {
          registerApp: () => said.push("started"),
          appFailed: (e: Error) => said.push(e.message),
          jsxDevRuntime: {},
        },
      };
      new Function("window", r.bundle ?? "")(window);
      return said;
    };
    expect(await run("")).toEqual(["started"]);
    expect(await run('const names = new Map<string, string>(); names.get("a")!.trim();')).toEqual([
      expect.stringMatching(/undefined/),
    ]);
  });

  it("takes the App's own colours: in a class, a style, a drawing, and over the theme's variables", async () => {
    const r = await checkParts({
      files: {
        "/App.tsx": `export default function App() {
  return <main className="bg-[#0b3d2e] text-amber-300" style={{ borderColor: "rgb(11 61 46)" }}><svg><rect fill="#ffb84d" width={4} height={4} /></svg></main>;
}`,
        "/styles.css": ":root:root { --chart-1: #0b6e4f; }",
      },
      definition: definition(),
    });
    expect(r.errors).toEqual([]);
    expect(r.bundle).toContain("0b3d2e");
    expect(r.bundle).toContain("--chart-1");
  });

  it("builds the API's example, each call as the skill shows it", async () => {
    const r = await checkParts({ files: API_CALLS_FILES, definition: supportDeskManifest("c") });
    expect(r.errors).toEqual([]);
  });

  it("finds class names in its code", () => {
    expect(candidatesOf({ "/App.tsx": 'className="p-4 @md:flex hover:bg-accent/10"' })).toEqual(
      expect.arrayContaining(["p-4", "@md:flex", "hover:bg-accent/10"]),
    );
    // Arbitrary values with commas, and classes built from strings joined in code.
    const built = candidatesOf({
      "/App.tsx":
        'const c = "grid grid-cols-[minmax(0,1fr)_auto] " + (on ? "bg-accent-soft" : "");\n<b className="@3xl:grid-cols-[minmax(280px,1fr)_minmax(0,2fr)]" />',
    });
    expect(built).toEqual(
      expect.arrayContaining([
        "grid-cols-[minmax(0,1fr)_auto]",
        "bg-accent-soft",
        "@3xl:grid-cols-[minmax(280px,1fr)_minmax(0,2fr)]",
      ]),
    );
  });

  it("passes the reference App whole: its bundle, its types against its own queries, and the rules", async () => {
    const r = await checkParts({
      files: SUPPORT_DESK_FILES,
      definition: supportDeskManifest("01a126d7-d169-7342-b819-0382f3cb5bff"),
    });
    expect([
      ...r.errors.map((e) => `${e.file}:${e.line} ${e.message}`),
      ...r.rules.map((x) => `${x.file}:${x.line} [${x.rule}] ${x.message}`),
    ]).toEqual([]);
    expect(r.ok).toBe(true);
  });
});
