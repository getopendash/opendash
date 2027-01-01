import { FRAME_METHODS, type OpenRows } from "@opendash/apps/protocol";
import { expect, type Page, test } from "@playwright/test";
import { type Desk, openApp } from "./desk";
import { answer, manifest } from "./tickets";

// Every figure opens the rows behind it, however the page draws it: in words, as a bar, a slice or a dot, as a point
// of its own chart or of OpenDash's. And the check names the ones that open nothing.

// biome-ignore-start lint/plugin: an App's own colours, which is what these check
const app = (body: string, script: string) => ({
  "/index.html": `<!doctype html><html lang="en"><head><link rel="stylesheet" href="styles.css"></head><body>${body}<script src="app.js"></script></body></html>`,
  "/styles.css":
    "body { margin: 0; padding: 40px; background: #fdf6e3; color: #22302b; font: 15px Geist, sans-serif; }",
  "/app.js": `const { html } = opendash; const $ = (s) => document.querySelector(s);\n${script}`,
});
// biome-ignore-end lint/plugin: an App's own colours, which is what these check
const weeks = answer({ query: "q_week" }).columns;
const [days, tickets] = [weeks[0]?.values as string[], weeks[1]?.values as number[]];
const opened = async (desk: Desk) => (await desk.said(FRAME_METHODS.open)) as OpenRows[];
const last = async (desk: Desk, n: number) => {
  await expect.poll(async () => (await opened(desk)).length).toBe(n);
  return (await opened(desk)).at(-1) as OpenRows;
};
/** The rows of one week, as the page beside the App is told of them. */
const week = (i: number) => ({
  drill: "q_week",
  measure: "tickets",
  value: tickets[i],
  group: { opened_week: days[i] },
  label: expect.stringMatching(/^Tickets, .*2026/),
});
const quiet = (page: Page) => {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(e.message));
  page.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
  return wrong;
};

test("a bar opens its own week, from rows the page sorted and copied, by mouse and by keyboard", async ({ page }) => {
  const wrong = quiet(page);
  const desk = await openApp(
    page,
    app(
      '<svg id="bars" width="600" height="120" role="img" aria-label="By week"></svg>',
      `opendash.query("q_week", (q) => { if (q.status !== "ok") return;
  const most = q.rows.map((r) => ({ ...r, tall: r.tickets })).sort((a, b) => b.tickets - a.tickets);
  $("#bars").innerHTML = html\`\${most.map((r, i) => html\`<rect \${q.opens(r, "tickets")} data-hint="Week\\n\${r.tickets} tickets" x="\${i * 50}" y="\${120 - r.tall}" width="40" height="\${r.tall}"/>\`)}\`; });`,
    ),
  );
  const bars = desk.frame.locator("#bars rect");
  await expect(bars).toHaveCount(10);
  const order = tickets.map((_, i) => i).sort((a, b) => (tickets[b] as number) - (tickets[a] as number));
  await bars.nth(0).hover();
  await expect(desk.frame.locator("od-hint")).toHaveCount(1);
  await bars.nth(0).click();
  expect(await last(desk, 1)).toMatchObject(week(order[0] as number));
  await bars.nth(3).focus();
  await page.keyboard.press("Enter");
  expect(await last(desk, 2)).toMatchObject({
    ...week(order[3] as number),
    shown: String(tickets[order[3] as number]),
  });
  await expect(bars.nth(3)).toHaveAttribute("aria-label", /^Tickets, .*Open its rows$/);
  expect(wrong).toEqual([]);
});

const CHART = (type: string, opens: string) =>
  app(
    '<div id="c" style="width:640px;height:300px"></div>',
    `opendash.query("q_week", (q) => { if (q.status === "ok") window.chart = opendash.chart($("#c"), { xAxis: { type: "category", data: q.rows.map((r) => r.opened_week) }, yAxis: {}, series: [{ type: "${type}", showSymbol: false, data: q.rows.map((r) => r.tickets) }] }${opens}); });`,
  );
/** Where a point is on the page, from the chart itself. */
const pointAt = async (desk: Desk, i: number, value: number) => {
  const [x, y] = await desk.frame.evaluate(
    ([i, v]) =>
      (window as never as { chart: { convertToPixel(f: object, v: unknown[]): number[] } }).chart.convertToPixel(
        { seriesIndex: 0 },
        [i, v],
      ),
    [i, value] as const,
  );
  const box = await desk.frame.locator("#c").boundingBox();
  return { x: (box?.x ?? 0) + (x ?? 0), y: (box?.y ?? 0) + (y ?? 0) };
};

test("a chart of the page's own opens the bar that's pressed, and nothing beside it", async ({ page }) => {
  const desk = await openApp(page, CHART("bar", ', (p) => q.opens(p.index, "tickets")'));
  const bar = await pointAt(desk, 4, 10);
  await page.mouse.click(bar.x, bar.y);
  expect(await last(desk, 1)).toMatchObject(week(4));
  const over = await pointAt(desk, 4, (tickets[4] as number) + 4);
  await page.mouse.click(over.x, over.y);
  await page.waitForTimeout(200);
  expect(await opened(desk)).toHaveLength(1);
});

test("a line opens the point nearest the press, and the arrows go along it", async ({ page }) => {
  const desk = await openApp(page, CHART("line", ', (p) => q.opens(p.index, "tickets")'));
  const near = await pointAt(desk, 6, tickets[6] as number);
  await page.mouse.click(near.x + 9, near.y - 9);
  expect(await last(desk, 1)).toMatchObject(week(6));
  await desk.frame.locator("#c").focus();
  for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"]) await page.keyboard.press(key);
  await expect(desk.frame.locator("#c [aria-live]")).toHaveText(`${days[1]}, ${tickets[1]}`);
  await page.keyboard.press("Enter");
  expect(await last(desk, 2)).toMatchObject(week(1));
});

test("a treemap drawn again and resized at once keeps every tile in its place", async ({ page }) => {
  const wrong = quiet(page);
  // Opening a number's rows does this: the App draws again, and its space shrinks while the tiles still move.
  const desk = await openApp(
    page,
    app(
      '<div id="c" style="width: 760px; height: 320px"></div><button id="go" type="button">Go</button><p id="said"></p>',
      `const draw = (n, name) => opendash.chart($("#c"), { series: [{ type: "treemap", nodeClick: false, breadcrumb: { show: false }, left: 0, right: 0, top: 0, bottom: 0, animationDurationUpdate: 400, data: Array.from({ length: n }, (_, i) => ({ name: name + i, value: 100 / (i + 1) })) }] });
opendash.query("q_week", (q) => { if (q.status === "ok") draw(8, "a"); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
$("#go").onclick = async () => {
  draw(24, "b"); await wait(700);
  const chart = draw(24, "b"); await wait(10);
  $("#c").style.width = "340px"; await wait(900);
  const data = chart.getModel().getSeriesByIndex(0).getData();
  const tiles = data.tree.root.children.filter((t) => t.getLayout()?.isInView && data.getItemGraphicEl(t.dataIndex));
  const astray = tiles.filter((t) => { const el = data.getItemGraphicEl(t.dataIndex), at = t.getLayout(); return Math.abs(el.x - at.x) > 1 || Math.abs(el.y - at.y) > 1; });
  $("#said").textContent = chart.getWidth() + " wide, " + tiles.length + " tiles, " + astray.length + " astray";
};`,
    ),
  );
  await desk.frame.getByRole("button", { name: "Go" }).click();
  await expect(desk.frame.locator("#said")).toHaveText("340 wide, 24 tiles, 0 astray");
  expect(wrong).toEqual([]);
});

test("a grid's filter box stays in view, and a grid keeps its width where its parent shrinks to fit", async ({
  page,
}) => {
  const queue = { ...manifest.queries.q_queue, rows: { pageSizes: [25], conditions: true } };
  const definition = { ...manifest, queries: { ...manifest.queries, q_queue: queue } } as typeof manifest;
  const desk = await openApp(
    page,
    app(
      '<div style="width: max-content"><div id="g"></div></div>',
      'opendash.draw($("#g"), "DataGrid", { query: "q_queue" });',
    ),
    { definition },
  );
  const width = (at: string) => desk.frame.locator(at).evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await expect(desk.frame.locator(".od-table .od-tr").first()).toBeVisible();
  const wide = await width(".od-table");
  expect(wide).toBeGreaterThan(900);
  await desk.frame.locator("#g").evaluate((el) => {
    (el.parentElement as HTMLElement).style.width = "420px";
  });
  await desk.frame.locator(".od-tscroll").evaluate((el) => {
    el.scrollLeft = 300;
  });
  await desk.frame
    .getByRole("button", { name: /^Filter / })
    .nth(3)
    .click();
  const box = desk.frame.locator(".od-filter-panel");
  await expect(box).toBeInViewport({ ratio: 1 });
  expect(await width(".od-filter-panel")).toBe(418);
});

test("a press right on a line's own dot opens it once, and the next press still opens", async ({ page }) => {
  // Opens by the point's name, which every way of pressing gives.
  const named = ', (p) => q.opens(q.rows.find((r) => String(r.opened_week) === p.name), "tickets")';
  const files = CHART("line", named);
  const script = files["/app.js"].replace("showSymbol: false", "showSymbol: true, symbolSize: 14");
  const desk = await openApp(page, { ...files, "/app.js": script });
  const dot = await pointAt(desk, 5, tickets[5] as number);
  await page.mouse.click(dot.x, dot.y);
  await page.waitForTimeout(200);
  expect(await opened(desk)).toHaveLength(1);
  expect(await last(desk, 1)).toMatchObject(week(5));
  const beside = await pointAt(desk, 8, tickets[8] as number);
  await page.mouse.click(beside.x + 12, beside.y + 12);
  expect(await last(desk, 2)).toMatchObject(week(8));
});

test("rows the page sorts in place still open their own, by the row and by its place", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      '<p id="p"></p>',
      `opendash.query("q_week", (q) => { if (q.status !== "ok") return; q.rows.sort((a, b) => b.tickets - a.tickets);
        $("#p").innerHTML = html\`\${q.show(q.rows[0], "tickets")} \${q.show(0, "tickets")}\`; });`,
    ),
  );
  const most = tickets.indexOf(Math.max(...tickets));
  const marks = desk.frame.locator("#p [data-od-figure]");
  await expect(marks).toHaveText([String(tickets[most]), String(tickets[most])]);
  for (const i of [0, 1]) {
    await marks.nth(i).click();
    expect(await last(desk, i + 1)).toMatchObject({ ...week(most), value: tickets[most] });
  }
});

test("OpenDash's own chart opens what's pressed inside an App", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      '<div id="c" style="width:640px"></div>',
      'opendash.draw($("#c"), "Chart", { query: "q_week", type: "bar", x: "opened_week", y: "tickets" });',
    ),
  );
  const canvas = desk.frame.locator("#c canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("The chart isn't there.");
  // Low in the middle of the plot there's always a bar.
  for (const x of [0.5, 0.53, 0.56]) {
    if ((await opened(desk)).length) break;
    await page.mouse.click(box.x + box.width * x, box.y + box.height * 0.8);
    await page.waitForTimeout(150);
  }
  expect(await last(desk, 1)).toMatchObject({ drill: "q_week", measure: "tickets" });
});

test("a row that isn't the answer's opens nothing and says why", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      '<p id="p"></p>',
      `opendash.query("q_week", (q) => { if (q.status === "ok") $("#p").innerHTML = html\`<b \${q.opens({ opened_week: "1999-01-04" }, "tickets")}>none</b>\`; });`,
    ),
  );
  await expect(desk.frame.locator("#p b")).toHaveText("none");
  await expect(desk.frame.locator("[data-od-figure]")).toHaveCount(0);
  const { findings } = await desk.probe();
  expect(findings.map((f) => f.message).join("\n")).toContain("one of its own rows");
});

test.describe("a total the page adds up itself", () => {
  const MIX = answer({ query: "q_mix" }).columns;
  const [months, priorities, paid] = MIX.map((c) => c.values) as [string[], string[], number[]];
  const urgent = priorities.flatMap((p, i) => (p === "urgent" ? [i] : []));
  const worth = urgent.reduce((n, i) => n + (paid[i] as number), 0);
  const money = (n: number) => `$${n.toLocaleString("en-US")}`;
  const draw = (words: string, more = "") =>
    app(
      `<p id="t"></p><p id="u"></p><div id="c" style="width:640px;height:200px"></div>`,
      `opendash.query("q_mix", (q) => { if (q.status !== "ok") return; const urgent = q.rows.filter((r) => r.priority === "urgent"); const sum = (rows) => rows.reduce((n, r) => n + r.paid, 0);
  $("#t").innerHTML = html\`\${${words}} from the urgent ones\`; ${more} });`,
    );

  test("opens the rows of every group in it, in words, as a mark and as a point of a chart", async ({ page }) => {
    const wrong = quiet(page);
    const desk = await openApp(
      page,
      draw(
        'q.show(urgent, "paid", "money")',
        `$("#u").innerHTML = html\`<button \${q.opens([...urgent, urgent[0]], "paid", "money")}>Urgent</button> \${q.show([], "paid")}\`;
  const ps = ["urgent", "high", "normal"], of = (p) => q.rows.filter((r) => r.priority === p);
  window.chart = opendash.chart($("#c"), { xAxis: { type: "category", data: ps }, yAxis: {}, series: [{ type: "bar", data: ps.map((p) => sum(of(p))) }] }, (p) => q.opens(of(p.name), "paid", "money"));`,
      ),
    );
    const total = {
      drill: "q_mix",
      measure: "paid",
      value: worth,
      shown: money(worth),
      label: "Paid, Jul 2026 to Sep 2026, urgent",
      groups: urgent.map((i) => ({ opened_month: months[i], priority: "urgent" })),
    };
    const words = desk.frame.locator("#t [data-od-figure]");
    await expect(words).toHaveText(money(worth));
    await words.click();
    expect(await last(desk, 1)).toMatchObject(total);
    // The same row twice is added up once, and no rows are nothing.
    await desk.frame.locator("#u button").click();
    expect(await last(desk, 2)).toMatchObject(total);
    await expect(desk.frame.locator("#u")).toHaveText("Urgent 0");
    const bar = await pointAt(desk, 0, 2000);
    await page.mouse.click(bar.x, bar.y);
    expect(await last(desk, 3)).toMatchObject(total);
    const { findings } = await desk.probe();
    expect(findings.filter((f) => f.kind === "use" || f.kind === "error")).toEqual([]);
    expect(wrong).toEqual([]);
  });

  test("of everything opens everything, whatever order the page put its rows in", async ({ page }) => {
    const desk = await openApp(
      page,
      draw(
        'q.show(q.rows.reverse(), "paid", "money")',
        `$("#u").innerHTML = html\`\${q.show(q.rows.slice(2), "paid")}\`;`,
      ),
    );
    const all = paid.reduce((n, x) => n + x, 0);
    await expect(desk.frame.locator("#t [data-od-figure]")).toHaveText(money(all));
    await desk.frame.locator("#t [data-od-figure]").click();
    const open = await last(desk, 1);
    expect(open).toMatchObject({ drill: "q_mix", value: all, label: "Paid", every: true });
    expect(open.groups).toBeUndefined();
    await desk.frame.locator("#u [data-od-figure]").click();
    // The two the page left out are the last two of the answer.
    expect((await last(desk, 2)).groups).toHaveLength(paid.length - 2);
  });

  test("is refused for a row that isn't there", async ({ page }) => {
    const desk = await openApp(page, draw('q.show([0, 99], "paid")'));
    await expect(desk.frame.locator("#t")).toHaveText("— from the urgent ones");
    expect((await desk.probe()).findings.map((f) => f.message).join("\n")).toContain("there's no row 99");
  });

  test("isn't there for one row that isn't", async ({ page }) => {
    const desk = await openApp(page, draw('html`${q.show(99, "paid")}<button ${q.opens(99, "paid")}>None</button>`'));
    await expect(desk.frame.locator("#t")).toContainText("—None from the urgent ones");
    await expect(desk.frame.locator("#t [data-od-figure]")).toHaveCount(0);
  });

  test("opens what it was added from, whatever the page does to a column", async ({ page }) => {
    const desk = await openApp(
      page,
      draw('q.show([0, 1], "paid", "money")', 'q.col("paid").reverse(); q.col("priority").reverse();'),
    );
    await desk.frame.locator("#t [data-od-figure]").click();
    const open = await last(desk, 1);
    expect(open).toMatchObject({ value: (paid[0] as number) + (paid[1] as number) });
    const [first] = (open.groups ?? []) as { priority: string }[];
    expect(first?.priority).toBe("urgent");
  });

  test("isn't guessed from a chart of something else, where a few of its numbers happen to be totals", async ({
    page,
  }) => {
    const desk = await openApp(
      page,
      draw(
        '"Totals"',
        `const ps = ["urgent", "high", "normal"];
  opendash.chart($("#c"), { xAxis: { type: "category" }, yAxis: {}, series: [{ type: "bar", data: [...ps.map((p) => sum(q.rows.filter((r) => r.priority === p))), 7, 9, 13, 16, 19, 21, 31] }] });`,
      ),
    );
    expect((await desk.probe()).findings.filter((f) => f.kind === "use")).toEqual([]);
  });

  test("is named by the check when it opens nothing, and says how to open it", async ({ page }) => {
    const desk = await openApp(page, draw('opendash.format(sum(urgent), "money")'));
    const { findings } = await desk.probe();
    expect(findings.filter((f) => f.kind === "use").map((f) => f.message)).toEqual([
      expect.stringMatching(/^“\$4,233” opens nothing.*a total of q_mix's rows.*q\.show\(rows, "paid"\)/),
    ]);
  });

  test("isn't named when a mark opens it, after the page sorted its rows", async ({ page }) => {
    const desk = await openApp(
      page,
      draw(
        'opendash.format(sum(urgent), "money")',
        `q.rows.reverse(); $("#u").innerHTML = html\`<button \${q.opens(urgent, "paid", "money")}>Urgent</button>\`;`,
      ),
    );
    expect((await desk.probe()).findings.filter((f) => f.kind === "use")).toEqual([]);
  });

  test("is asked for when a chart draws it and its points open nothing", async ({ page }) => {
    const desk = await openApp(
      page,
      draw(
        '"Totals"',
        `const ps = ["urgent", "high", "normal"];
  opendash.chart($("#c"), { xAxis: { type: "category", data: ps }, yAxis: {}, series: [{ type: "bar", data: ps.map((p) => sum(q.rows.filter((r) => r.priority === p))) }] });`,
      ),
    );
    expect((await desk.probe()).findings.filter((f) => f.kind === "use").map((f) => f.message)).toEqual([
      expect.stringMatching(/^The chart on #c draws totals of q_mix's figures.*the rows each point adds up/),
    ]);
  });

  test("is refused for what doesn't add up: averages say why, and draw nothing", async ({ page }) => {
    const desk = await openApp(page, draw('q.show(urgent, "waited")'));
    await expect(desk.frame.locator("#t")).toHaveText("— from the urgent ones");
    const { findings } = await desk.probe();
    expect(findings.map((f) => f.message).join("\n")).toContain("waited can't be added up over rows");
  });
});

test("the check says when an amount of a record was asked to open, and what opens instead", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      '<ul id="l"></ul>',
      'opendash.query("q_all", (q) => { if (q.status === "ok") $("#l").innerHTML = html`${q.rows.slice(0, 5).map((r) => html`<li>${q.show(r, "account")} ${q.show(r, "paid", "money")}</li>`)}`; });',
    ),
  );
  const { findings } = await desk.probe();
  expect(findings.filter((f) => f.kind === "use").map((f) => f.message)).toEqual([
    expect.stringMatching(/^q_all lists records, so its paid opens nothing.*query of measures by that record/),
  ]);
});

test.describe("the check", () => {
  const PLAIN = `<p id="total"></p><svg id="bars" width="600" height="120" role="img" aria-label="By week"></svg><div id="c" style="width:640px;height:200px"></div>`;
  const script = (marked: boolean) => `
opendash.query("q_waiting", (q) => { if (q.status === "ok") $("#total").innerHTML = ${marked ? 'html`${q.show(0, "waiting")} tickets are waiting`' : "html`${opendash.format(q.rows[0].waiting)} tickets are waiting`"}; });
opendash.query("q_week", (q) => { if (q.status !== "ok") return;
  $("#bars").innerHTML = html\`\${q.rows.map((r, i) => html\`<rect ${marked ? '${q.opens(r, "tickets")}' : ""} data-hint="Week\\n\${r.tickets * 100} seconds" x="\${i * 50}" y="0" width="40" height="\${r.tickets}"/>\`)}\`;
  opendash.chart($("#c"), { xAxis: { type: "category" }, yAxis: {}, series: [{ type: "bar", data: q.rows.map((r) => r.tickets) }] }${marked ? ', (p) => q.opens(p.index, "tickets")' : ""}); });`;
  const used = async (page: Page, marked: boolean) => {
    const desk = await openApp(page, app(PLAIN, script(marked)));
    const { findings } = await desk.probe();
    // Nothing's opened by looking.
    expect(await opened(desk)).toEqual([]);
    return findings.filter((f) => f.kind === "use").map((f) => f.message);
  };

  test("names a total and a chart that open nothing, and how to open them", async ({ page }) => {
    const said = await used(page, false);
    expect(said).toEqual([
      expect.stringMatching(/^“412” opens nothing when pressed \(q_waiting\).*q\.show\(row, "waiting"\)/),
      expect.stringMatching(/^The chart on #c draws q_week's figures.*q\.opens\(p\.index, "tickets"\)/),
    ]);
  });

  test("says nothing of a page whose figures open", async ({ page }) => {
    expect(await used(page, true)).toEqual([]);
  });

  test("doesn't take a name's digits for a figure", async ({ page }) => {
    const desk = await openApp(
      page,
      app(
        // biome-ignore lint/plugin: a ticket's number, not a colour
        '<p>Ticket #412, order INV-412, 412-B</p><p id="n"></p>',
        'opendash.query("q_waiting", (q) => { $("#n").textContent = q.status; });',
      ),
    );
    const { findings } = await desk.probe();
    expect(findings.filter((f) => f.kind === "use")).toEqual([]);
  });

  test("says a mark that was typed in, which would open nothing", async ({ page }) => {
    const desk = await openApp(
      page,
      app(
        '<button data-od-figure="99:0:waiting" id="b">412</button><p id="n"></p>',
        'opendash.query("q_waiting", (q) => { $("#n").textContent = q.status; });',
      ),
    );
    const { findings } = await desk.probe();
    expect(findings.map((f) => f.message).join("\n")).toMatch(/A mark is there to open rows and would open none/);
  });

  test("doesn't take words that wrap beside a name for words that lie on each other", async ({ page }) => {
    const desk = await openApp(
      page,
      app(
        `<p style="width:220px"><b>Northwind Traders</b> <span>has waited since the first of May for a refund</span> <i>36 days</i></p><p id="n"></p>`,
        'opendash.query("q_waiting", (q) => { $("#n").textContent = q.status; });',
      ),
    );
    const { findings } = await desk.probe();
    expect(findings.filter((f) => f.kind === "overlap")).toEqual([]);
  });
});

test("a press copies through the page around it; no press, and reading what's there, are refused", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      '<button id="b">Copy the note</button><p id="n"></p>',
      `const say = (e) => { $("#n").textContent += e.name + ". "; };
navigator.clipboard.writeText("unasked").catch(say); navigator.clipboard.readText().catch(say);
$("#b").onclick = () => navigator.clipboard.writeText("Hello Maya,\\nabout your seats").then(() => { $("#n").textContent += "Copied."; });`,
    ),
    { early: true },
  );
  await expect(desk.frame.locator("#n")).toHaveText("NotAllowedError. NotAllowedError. ");
  await desk.frame.locator("#b").click();
  await expect(desk.frame.locator("#n")).toContainText("Copied.");
  expect(desk.copied).toEqual(["Hello Maya,\nabout your seats"]);
});

test("an empty date opens on the month the page gives it", async ({ page }) => {
  const desk = await openApp(
    page,
    app('<label>Follow up on <input type="date" id="d" data-start="2026-10-07"></label>', "void 0;"),
    { early: true },
  );
  await desk.frame.locator("#d").focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(desk.frame.locator("od-month")).toHaveCount(1);
  await expect(desk.frame.locator("#d")).toHaveValue("");
  await page.keyboard.press("Enter");
  await expect(desk.frame.locator("#d")).toHaveValue("2026-10-07");
});
