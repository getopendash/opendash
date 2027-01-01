import type { Definition } from "@opendash/apps/dashboard";
import { PAGE_DTS } from "@opendash/apps/kit-reference";
import { FRAME_METHODS, HOST_METHODS, PICTURE_PREFIX } from "@opendash/apps/protocol";
import { expect, test } from "@playwright/test";
import { openApp } from "./desk";
import { answer, manifest } from "./tickets";

// biome-ignore-start lint/plugin: an App's own colours, which is what these check
/** The App's colours, as a browser gives them back. */
const OWN = {
  page: "rgb(253, 246, 227)",
  ink: "rgb(34, 48, 43)",
  paper: "rgb(255, 255, 255)",
  text: "rgb(27, 36, 48)",
};
const LIGHT_ROOT = ":root:root, :root[data-theme]:root { --surface: #ffffff; --foreground: #1b2430; }";
/** An App as a web page: its own markup, stylesheet and script, nothing of the kit's but the data. */
const PAGE = {
  "/index.html": `<!doctype html>
<html lang="en">
<head><link rel="stylesheet" href="styles.css"></head>
<body>
  <aside><h1>Tickets</h1><p><span id="waiting"></span> waiting</p></aside>
  <main id="queue"></main>
  <svg id="line" viewBox="0 0 100 20" width="100" height="20"></svg>
  <div id="chart" style="height: 160px"></div>
  <section id="grid"></section>
  <script src="app.js"></script>
</body>
</html>`,
  "/styles.css": `:root { --background: #fdf6e3; --surface: #ffffff; --foreground: #22302b; --muted: #5d6b65; --border: #e2d9bd; --accent: #0b6e4f; }
body { margin: 0; background: var(--background); font-family: Geist, sans-serif; display: grid; grid-template-columns: 200px 1fr; }
article { border: 1px solid var(--border); padding: 8px; }`,
  "/app.js": `const { html } = opendash;
const $ = (s) => document.querySelector(s);
document.addEventListener("DOMContentLoaded", () => { document.body.dataset.ready = "yes"; });
opendash.query("q_queue", (q) => {
  $("#queue").innerHTML = q.status === "loading" ? "Loading" : html\`\${q.rows.slice(0, 3).map((r) => html\`
    <article data-id="\${r.id}">
      <h2>\${r.subject}</h2>
      <p>\${q.work.of(r.id).owner ?? "no one"} · \${q.work.of(r.id).status ?? "waiting"}</p>
      <button>Take \${r.id}</button>
    </article>\`)}\`;
  for (const card of document.querySelectorAll("article"))
    card.querySelector("button").onclick = () =>
      q.work.set(card.dataset.id, { ownerId: q.work.me, status: q.work.statuses[0] });
});
opendash.query("q_waiting", (q) => { $("#waiting").innerHTML = q.status === "ok" ? q.show(0, "waiting") : "…"; });
$("#line").innerHTML = '<path d="M0 10 L100 10" stroke="black"/><circle cx="50" cy="10" r="3"/>';
opendash.chart($("#chart"), { xAxis: { type: "category", data: ["a", "b"] }, yAxis: {}, series: [{ type: "bar", data: [1, 2] }] });
opendash.draw($("#grid"), "DataGrid", { query: "q_all" });
`,
};
// biome-ignore-end lint/plugin: an App's own colours, which is what these check

test.describe("an App written as a web page", () => {
  test("draws its own page from live answers, with the team's work, a chart, a table and a figure that opens", async ({
    page,
  }) => {
    const wrong: string[] = [];
    page.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
    const desk = await openApp(page, PAGE);
    const card = desk.frame.locator("article").first();
    await expect(card).toContainText("no one · waiting");
    await card.getByRole("button").click();
    await expect(card).toContainText("Maya · Taking it");
    expect(desk.saved).toHaveLength(1);
    await expect(desk.frame.locator("body")).toHaveAttribute("data-ready", "yes");
    // Its shapes are a drawing's, its chart is drawn, the kit's table stands where it was put.
    expect(await desk.frame.evaluate(() => document.querySelector("#line path") instanceof SVGPathElement)).toBe(true);
    await expect(desk.frame.locator("#chart canvas")).toHaveCount(1);
    await expect(desk.frame.locator("#grid [data-od-cell]").first()).toBeVisible();
    // Its body is the frame's: the two columns it asked for.
    const [aside, main] = await desk.frame.evaluate(() =>
      ["aside", "main"].map((s) => (document.querySelector(s) as HTMLElement).getBoundingClientRect().x),
    );
    expect([aside, main]).toEqual([0, 200]);
    await desk.frame.locator("#waiting [data-od-figure]").click();
    await expect.poll(async () => (await desk.said(FRAME_METHODS.open)).length).toBe(1);
    const seen = await desk.probe();
    expect(seen.findings.filter((f) => f.kind === "error" || f.kind === "failed")).toEqual([]);
    expect(seen.picture).toMatch(/^data:image\/jpeg/);
    expect(wrong).toEqual([]);
  });

  // Both ways a theme reaches the frame: the computer's, and what OpenDash tells it.
  for (const [colorScheme, told] of [
    ["light", null],
    ["dark", null],
    ["light", "dark"],
    ["dark", "light"],
  ] as const)
    test(`keeps its own colours and Geist on a ${colorScheme} computer${told ? ` with OpenDash in ${told}` : ""}, the kit's pieces with it`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      const desk = await openApp(page, {
        ...PAGE,
        "/app.js": `${PAGE["/app.js"]}\nconst field = document.createElement("div"); field.className = "od-field"; field.innerHTML = '<input type="search">'; document.body.append(field);`,
      });
      const look = await desk.frame.evaluate(async (theme) => {
        if (theme) document.documentElement.dataset.theme = theme;
        await document.fonts.ready;
        const of = (s: string) => getComputedStyle(document.querySelector(s) as Element);
        return {
          page: of("body").backgroundColor,
          ink: of("h1").color,
          field: of(".od-field input").backgroundColor,
          typed: of(".od-field input").color,
          font: of("body").fontFamily,
          loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', "")),
        };
      }, told);
      expect(look).toMatchObject({
        page: OWN.page,
        ink: OWN.ink,
        field: OWN.paper,
        typed: OWN.ink,
        font: "Geist, sans-serif",
      });
      expect(look.loaded).toContain("Geist");
    });

  test("a React App with a light page of its own has no black fields in dark mode", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const desk = await openApp(page, {
      "/App.tsx": `import { Search } from "@opendash/app";
export default function App() { return <Search value="" onChange={() => {}} placeholder="Find" />; }`,
      "/styles.css": LIGHT_ROOT,
    });
    // As OpenDash tells its frame.
    await desk.frame.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    const field = desk.frame.getByPlaceholder("Find");
    await expect(field).toHaveCSS("background-color", OWN.paper);
    await expect(field).toHaveCSS("color", OWN.text);
  });

  test("a string turned into markup brings in nothing that loads, runs, leaves or restyles", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (r) => r.url().includes("evil") && asked.push(r.url()));
    const desk = await openApp(page, PAGE);
    const left = await desk.frame.evaluate(() => {
      const nasty = `<b onclick="window.hit=1">kept</b><a href="https://evil.test/a">x</a><img src="https://evil.test/i.png" onerror="window.hit=1">
<script>window.hit=1</script><style>*{display:none}</style><iframe src="https://evil.test/f"></iframe><form action="https://evil.test"><button formaction="https://evil.test">s</button></form>
<svg><a href="https://evil.test"><text>t</text></a><use href="https://evil.test/#u"></use><script>window.hit=1</script><style>*{display:none}</style><foreignObject><a href="https://evil.test">f</a></foreignObject></svg>
<math href="https://evil.test"><mi>m</mi></math><template><a href="https://evil.test">t</a><script>window.hit=1</script></template>
<object data="https://evil.test"></object><link rel="stylesheet" href="https://evil.test/c.css"><meta http-equiv="refresh" content="0;url=https://evil.test">`;
      const ways: Record<string, (el: Element) => void> = {
        innerHTML: (el) => {
          el.innerHTML = nasty;
        },
        outerHTML: (el) => {
          const kid = document.createElement("i");
          el.append(kid);
          kid.outerHTML = nasty;
        },
        insertAdjacentHTML: (el) => el.insertAdjacentHTML("beforeend", nasty),
        shadow: (el) => {
          el.attachShadow({ mode: "open" }).innerHTML = nasty;
        },
        svg: (el) => {
          const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          el.append(svg);
          svg.innerHTML = `<circle r="1"/></svg>${nasty}<svg>`;
        },
        template: (el) => {
          const t = document.createElement("template");
          t.innerHTML = nasty;
          el.append(t.content);
        },
      };
      const out: Record<string, string[]> = {};
      for (const [way, put] of Object.entries(ways)) {
        const el = document.createElement("div");
        document.body.append(el);
        put(el);
        const seen: string[] = [];
        const walk = (n: ParentNode) => {
          for (const e of n.querySelectorAll("*")) {
            const attrs = e
              .getAttributeNames()
              .filter((a) => /^on|href|src|action|data$/.test(a))
              .map((a) => `[${a}]`);
            if (
              /^(a|script|style|iframe|form|use|foreignobject|math|object|link|meta)$/i.test(e.localName) ||
              attrs.length
            )
              seen.push(e.localName + attrs.join(""));
            if (e instanceof HTMLTemplateElement) walk(e.content);
          }
        };
        walk(el.shadowRoot ?? el);
        out[way] = seen;
      }
      // Built-ins replaced by an App change nothing: the cleaner holds its own.
      Set.prototype.has = () => false;
      String.prototype.toLowerCase = () => "b";
      Element.prototype.getAttributeNames = () => [];
      const again = document.createElement("div");
      again.innerHTML = nasty;
      out.replaced = [...again.querySelectorAll("a,script,style,iframe,form,[onclick],[onerror]")].map(
        (e) => e.localName,
      );
      return { out, hit: (window as never as { hit?: number }).hit ?? null };
    });
    for (const [way, seen] of Object.entries(left.out)) expect(seen, way).toEqual([]);
    await page.waitForTimeout(500);
    expect(left.hit).toBeNull();
    expect(asked).toEqual([]);
    // A value in the page's own markup is text, whatever it holds.
    expect(
      await desk.frame.evaluate(() =>
        String((window as never as { opendash: { html: typeof String.raw } }).opendash.html`<p>${"<b>hi</b>"}</p>`),
      ),
    ).toBe("<p>&lt;b&gt;hi&lt;/b&gt;</p>");
  });

  test("says why when its script stops, on the page and in the check", async ({ page }) => {
    const desk = await openApp(page, { ...PAGE, "/app.js": `opendash.query("q_queue", () => {}); nothing.here();` });
    await expect(desk.frame.getByText(/This App's script stopped: nothing is not defined/)).toBeVisible();
    const seen = await desk.probe();
    expect(seen.findings.map((f) => f.message).join("\n")).toMatch(/its script stopped: nothing is not defined/);
  });

  test("gives a yes/no as true or false, and text that happens to say true as text", async ({ page }) => {
    const desk = await openApp(page, {
      ...PAGE,
      "/app.js": `opendash.query("q_late", (q) => { if (q.status === "ok") document.querySelector("#queue").textContent = JSON.stringify(q.rows.map((r) => [r.late, r.priority])); });`,
    });
    await expect(desk.frame.locator("#queue")).toHaveText('[[true,"high"],[false,"true"],[null,"low"]]');
  });

  test("gives the same rows again when only the work changed", async ({ page }) => {
    const desk = await openApp(page, {
      ...PAGE,
      "/app.js": `let kept = null;
const queue = document.querySelector("#queue");
queue.innerHTML = "<button>Take</button><p></p>";
opendash.query("q_late", (q) => {
  if (q.status !== "ok") return;
  kept ??= q.rows[0];
  queue.firstElementChild.onclick = () => q.work.set(1, { ownerId: q.work.me });
  queue.lastElementChild.textContent = (q.work.of(1).owner ? "taken" : "free") + ", at " + q.rows.indexOf(kept);
});`,
    });
    await expect(desk.frame.locator("#queue p")).toHaveText("free, at 0");
    await desk.frame.getByRole("button", { name: "Take" }).click();
    await expect(desk.frame.locator("#queue p")).toHaveText("taken, at 0");
  });

  test("takes OpenDash's filters and summary where it wants them, and sets a filter from its own button", async ({
    page,
  }) => {
    const definition = {
      ...manifest,
      filters: {
        f_period: { kind: "period", label: "Opened", default: "last_12_months" },
        f_priority: { kind: "select", label: "Priority", options: ["high", "low"], default: [] },
      },
      queries: {
        ...manifest.queries,
        q_all: { ...manifest.queries.q_all, filters: { f_priority: "priority", f_period: "opened" } },
      },
      summaries: { s_week: { queries: ["q_week"], prompt: "what changed" } },
    } as Definition;
    const desk = await openApp(
      page,
      {
        ...PAGE,
        "/index.html":
          '<div id="period"></div><div id="all"></div><div id="words"></div><button id="high">High only</button><p id="said"></p><script src="app.js"></script>',
        "/app.js": `const $ = (id) => document.getElementById(id);
opendash.draw($("period"), "Filter", { id: "f_period" });
opendash.draw($("all"), "Filters");
opendash.draw($("words"), "Summary", { id: "s_week" });
const priority = opendash.filter("f_priority");
const say = () => { $("said").textContent = [priority.value].flat().join() || "every priority"; };
opendash.query("q_all", say);
opendash.onChange(say);
$("high").addEventListener("click", () => priority.set(["high"]));`,
      },
      { definition },
    );
    await expect(desk.frame.locator("#period")).toContainText("Last 12 months");
    await expect(desk.frame.locator("#all")).toContainText("Priority");
    await expect(desk.frame.locator("#words p").first()).toBeVisible();
    await expect(desk.frame.locator("#said")).toHaveText("every priority");
    await desk.frame.locator("#high").click();
    await expect(desk.frame.locator("#said")).toHaveText("high");
    expect(await desk.said(FRAME_METHODS.error)).toEqual([]);
  });

  test("can be selected piece by piece: its markup by its line, what its script drew by the element around it", async ({
    page,
  }) => {
    const desk = await openApp(page, PAGE);
    await expect(desk.frame.locator("article h2").first()).toBeVisible();
    await page.evaluate(
      (method) =>
        document
          .querySelector("iframe")
          ?.contentWindow?.postMessage({ jsonrpc: "2.0", method, params: { on: true } }, "*"),
      HOST_METHODS.pick,
    );
    await desk.frame.locator("h1").click();
    await desk.frame.locator("article h2").first().click();
    await expect
      .poll(async () => ((await desk.said(FRAME_METHODS.picked)) as { src?: string }[]).map((p) => p.src))
      .toEqual([expect.stringMatching(/^\/index\.html:5:/), expect.stringMatching(/^\/index\.html:6:/)]);
    // Selecting presses nothing on the page.
    expect(desk.saved).toEqual([]);
  });

  for (const width of [1280, 390])
    test(`is measured and pictured for the analyst at ${width}px`, async ({ page }, info) => {
      const desk = await openApp(page, PAGE, { width });
      const { picture, findings } = await desk.probe();
      expect(picture?.startsWith(PICTURE_PREFIX)).toBe(true);
      const jpeg = Buffer.from((picture ?? "").slice(PICTURE_PREFIX.length), "base64");
      await info.attach("picture", { body: jpeg, contentType: "image/jpeg" });
      // A blank page packs into next to nothing.
      expect(jpeg.length).toBeGreaterThan(12_000);
      expect(findings.filter((f) => /script|error/i.test(JSON.stringify(f)))).toEqual([]);
    });

  test("another screen is measured by pressing its tab, once, and columns that run together are said", async ({
    page,
  }) => {
    const row = (gap: string) =>
      `<table style="border-collapse: collapse"><tr><td style="padding: 0; width: 200px; text-align: right">$1,000</td><td style="padding: 0 0 0 ${gap}">Nov 2, 2026</td></tr></table>`;
    // Names cut off with "…", by the cell or by what's in it: the next column stands clear of them.
    const long = "A name far longer than the column it stands in, whatever the width";
    const ellipsis = "overflow: hidden; text-overflow: ellipsis; white-space: nowrap";
    const cut = `<table style="table-layout: fixed; width: 400px"><tr><td style="${ellipsis}; width: 120px; padding: 0 16px 0 0"><span style="display: block; ${ellipsis}">${long}</span></td><td>Nov 2, 2026</td></tr></table><div role="table"><div role="row" style="display: flex; gap: 16px"><div style="${ellipsis}; width: 120px">${long}</div><div>Nov 2, 2026</div></div></div>`;
    const desk = await openApp(page, {
      ...PAGE,
      "/index.html": PAGE["/index.html"].replace(
        "<script",
        `<div role="tablist"><button role="tab">Renewals <b>12</b></button><button role="tab">Apart</button><button role="tab">Cut</button></div><section id="screen"></section><script`,
      ),
      "/app.js": `${PAGE["/app.js"]}
let pressed = 0;
const screens = { Renewals: '${row("0")}', Apart: '${row("20px")}', Cut: '${cut}' };
for (const tab of document.querySelectorAll("[role=tab]"))
  tab.addEventListener("click", () => {
    pressed += 1;
    $("#screen").dataset.pressed = String(pressed);
    $("#screen").innerHTML = screens[tab.firstChild.textContent.trim()];
  });
`,
    });
    const said = async (press?: string[]) => (await desk.probe(press)).findings.map((f) => f.message).join("\n");
    expect(await said()).not.toContain("run together");
    expect(await said(["renewals"])).toContain("run together at 1280px: “$1,000” and “Nov 2, 2026”");
    // Measured again, it isn't pressed again.
    expect(await said(["renewals"])).toContain("run together");
    await expect(desk.frame.locator("#screen")).toHaveAttribute("data-pressed", "1");
    expect(await said(["Apart"])).not.toContain("run together");
    expect(await said(["Cut"])).not.toContain("run together");
    // A label in its bar is a drawing; two labels over each other can't be read.
    const drawn = (x: number) =>
      desk.frame.evaluate((x) => {
        const line = document.querySelector("#line") as SVGElement;
        line.innerHTML = `<rect width="90" height="20"/><text x="4" y="14">Paid</text><text x="${x}" y="14">Late</text>`;
      }, x);
    await drawn(60);
    expect(await said()).not.toContain("overlap");
    await drawn(10);
    expect(await said()).toContain("“Paid” and <text> “Late” overlap");
    expect(await said(["Nowhere"])).toContain('No button or tab on the page says "Nowhere"');
  });

  for (const width of [1280, 390])
    test(`the kit's table with long names isn't said to run together at ${width}px`, async ({ page }) => {
      const long =
        "A very long subject that never fits the column it stands in, however wide the page is made. ".repeat(3);
      const desk = await openApp(page, PAGE, {
        width,
        answers: (ask) => {
          const a = answer(ask);
          const columns = a.columns.map((c) => (c.name === "subject" ? { ...c, values: c.values.map(() => long) } : c));
          return { ...a, columns } as typeof a;
        },
      });
      await expect(desk.frame.locator("#grid [data-od-cell]").first()).toBeVisible();
      expect((await desk.probe()).findings.map((f) => f.message).join("\n")).not.toContain("run together");
    });

  test("the page's object is what its reference says", async ({ page }) => {
    const desk = await openApp(page, PAGE);
    const has = await desk.frame.evaluate(() => Object.keys((window as never as { opendash: object }).opendash));
    const object = PAGE_DTS.slice(PAGE_DTS.indexOf("declare const opendash: {"), PAGE_DTS.indexOf("\n};"));
    const said = [...object.matchAll(/^ {2}(\w+)[(:]/gm)].map((m) => m[1]);
    expect(said.sort()).toEqual(has.sort());
  });
});
