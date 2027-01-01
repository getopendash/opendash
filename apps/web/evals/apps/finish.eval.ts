import type { Definition } from "@opendash/apps/dashboard";
import { expect, type Frame, type Page, test } from "@playwright/test";
import { openApp, PEOPLE } from "./desk";
import { answer, manifest } from "./tickets";

// What the frame makes of a page's plain HTML: a select's menu, a date's month, a hint, a side panel, what's said of a
// change, and the person's place when the page writes itself again. Each as someone uses it: pressed, typed, tabbed.

// biome-ignore-start lint/plugin: an App's own colours, which is what these check
const PAPER = "rgb(253, 246, 227)";
const INK = "rgb(34, 48, 43)";
const app = (body: string, script: string, css = "") => ({
  "/index.html": `<!doctype html><html lang="en"><head><link rel="stylesheet" href="styles.css"></head><body>${body}<script src="app.js"></script></body></html>`,
  "/styles.css": `body { margin: 0; padding: 40px; background: #fdf6e3; color: #22302b; font: 15px Geist, sans-serif; } ${css}`,
  "/app.js": `const { html } = opendash; const $ = (s) => document.querySelector(s);\n${script}`,
});
const LIST = app(
  '<select id="who" aria-label="Who" style="height:40px;width:220px;border:1px solid #888;border-radius:12px;background:#fdf6e3"><option value="" hidden>Give to…</option></select><ul id="rows"></ul>',
  `opendash.query("q_queue", (q) => {
  if (q.status !== "ok" || q.work.status !== "ok") return;
  if ($("#who").options.length === 1) for (const p of q.work.people) $("#who").insertAdjacentHTML("beforeend", html\`<option value="\${p.id}" data-note="\${p.name.length} letters">\${p.name}</option>\`);
  $("#who").onchange = () => q.work.set(q.rows[0].id, { ownerId: $("#who").value }, "The first one");
  $("#rows").innerHTML = html\`\${q.rows.slice(0, 6).map((r) => html\`<li data-hint="\${r.subject}\\n\${r.waiting_days} days">
    <b>\${q.work.of(r.id).owner ?? "no one"}</b>
    \${q.work.of(r.id).ownerId ? "" : html\`<button type="button" data-id="\${r.id}">Take</button>\`}
    <input aria-label="Note" name="note" data-id="\${r.id}" value="\${q.work.of(r.id).note ?? ""}">
  </li>\`)}\`;
  for (const b of document.querySelectorAll("#rows button")) b.addEventListener("click", () => q.work.set(b.dataset.id, { ownerId: q.work.me, status: "Taking it" }));
});`,
);
// biome-ignore-end lint/plugin: an App's own colours, which is what these check
/** Safari leaves buttons out of Tab, and out of what a press focuses, unless Option is held or the person asks for it. */
const tab = (page: Page) =>
  page.keyboard.press(page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab");
const quiet = (page: Page) => {
  const wrong: string[] = [];
  page.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
  page.on("pageerror", (e) => wrong.push(e.message));
  return wrong;
};

/** Two rows that change places when the test says so (`turn`), each with a select and a note. */
const TURNING = (key: boolean) =>
  app(
    '<div id="rows"></div><p id="out"></p>',
    `let rows = [["1", "Acme"], ["2", "Beta"]];
const draw = () => { $("#rows").innerHTML = html\`\${rows.map(([id, name]) => html\`<div ${key ? "data-id" : "lang"}="\${id}"><b>\${name}</b> <select aria-label="Who \${name}"><option value="" hidden>Give to…</option><option>Ann</option><option>Ben</option></select> <input aria-label="Note" name="note"></div>\`)}\`;
  for (const s of document.querySelectorAll("#rows select")) s.onchange = () => { $("#out").textContent = s.getAttribute("aria-label") + ": " + s.value; }; };
draw(); window.turn = (next) => { rows = next ?? rows.toReversed(); draw(); };`,
  );

const turn = (frame: Frame, next?: string[][]) =>
  frame.evaluate((to) => (window as never as { turn(to?: string[][]): void }).turn(to), next);

test.describe("a select of the page's own", () => {
  test("opens in the App's look, by mouse, and sets its value as the browser would", async ({ page }) => {
    const wrong = quiet(page);
    const { frame, saved } = await openApp(page, LIST);
    const select = frame.locator("#who");
    await select.click();
    // The browser's own menu stayed shut.
    expect(await select.evaluate((s) => s.matches(":open"))).toBe(false);
    const menu = frame.locator("od-menu");
    await expect(menu).toHaveCount(1);
    const look = await menu.evaluate((m) => {
      const s = (k: string) => (m as HTMLElement).style.getPropertyValue(k);
      return {
        ground: s("--od-ground"),
        ink: s("--od-ink"),
        corner: s("--od-corner"),
        font: getComputedStyle(m).fontFamily,
      };
    });
    expect(look).toEqual({ ground: PAPER, ink: INK, corner: "12px", font: "Geist, sans-serif" });
    const at = (await menu.boundingBox()) as { x: number; y: number; width: number; height: number };
    const from = (await select.boundingBox()) as typeof at;
    expect(at.y).toBeGreaterThanOrEqual(from.y + from.height);
    expect(at.width).toBeGreaterThanOrEqual(from.width);
    // Two people, no placeholder: the second row is Bob.
    await page.mouse.click(at.x + 60, at.y + at.height - 20);
    await expect(menu).toHaveCount(0);
    await expect(frame.locator("#rows b").first()).toHaveText("Bob");
    expect(saved).toEqual([{ section: "q_queue", set: { key: expect.any(String), ownerId: PEOPLE[1]?.id } }]);
    expect(wrong).toEqual([]);
  });

  test("works from the keyboard alone, and gives the focus back", async ({ page }) => {
    const { frame, saved } = await openApp(page, LIST);
    await frame.locator("#who").focus();
    await page.keyboard.press("ArrowDown");
    await expect(frame.locator("od-menu")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(frame.locator("od-menu")).toHaveCount(0);
    await expect(frame.locator("#who")).toBeFocused();
    expect(saved).toEqual([]);
    await page.keyboard.press("Enter");
    await page.keyboard.type("b");
    await page.keyboard.press("Enter");
    await expect(frame.locator("#rows b").first()).toHaveText("Bob");
    await expect(frame.locator("#who")).toBeFocused();
  });

  test("searches a long list, and closes with a press outside", async ({ page }) => {
    const names = Array.from({ length: 30 }, (_, i) => `<option>Plan ${i + 1}</option>`).join("");
    const { frame } = await openApp(
      page,
      app(
        `<select id="s">${names}</select><p id="out"></p><button id="b">B</button>`,
        `$("#s").onchange = () => { $("#out").textContent = $("#s").value; }; document.addEventListener("keydown", (e) => { $("#out").dataset.keys = ($("#out").dataset.keys ?? "") + e.key; });`,
      ),
    );
    await frame.locator("#s").click();
    await page.keyboard.type("27");
    await page.keyboard.press("Enter");
    await expect(frame.locator("#out")).toHaveText("Plan 27");
    // What's typed in its search is no shortcut of the page's.
    await expect(frame.locator("#out")).not.toHaveAttribute("data-keys", /.+/);
    await frame.locator("#s").click();
    await page.mouse.click(1100, 700);
    await expect(frame.locator("od-menu")).toHaveCount(0);
  });
});

test("an open menu goes with its own record when the page writes itself again", async ({ page }) => {
  const { frame } = await openApp(page, TURNING(true));
  await frame.locator("#rows select").first().click();
  const menu = frame.locator("od-menu");
  await expect(menu).toHaveCount(1);
  await turn(frame);
  await expect(frame.locator("#rows b").first()).toHaveText("Beta");
  // Acme's menu is under Acme, now the second row.
  const row = (await frame.locator("#rows select").nth(1).boundingBox()) as { y: number; height: number };
  await expect.poll(async () => (await menu.boundingBox())?.y).toBeGreaterThan(row.y + row.height);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(frame.locator("#out")).toHaveText("Who Acme: Ben");
  // Its record gone, it closes: what's chosen can't go to another.
  await frame.locator("#rows select").first().click();
  await expect(menu).toHaveCount(1);
  await turn(frame, [["3", "Cedar"]]);
  await expect(menu).toHaveCount(0);
});

test("a date in the kit's own table hears of the day that's picked", async ({ page }) => {
  const { frame, saved } = await openApp(
    page,
    app('<div id="list"></div>', `opendash.draw($("#list"), "DataGrid", { query: "q_queue" });`),
  );
  const row = frame.locator(".od-tr").first();
  await row.click({ position: { x: 60, y: 10 } });
  await row.getByLabel("Note, follow-up and history of 5000").click();
  await frame
    .locator(".od-work-card")
    .getByLabel("Follow up on 5000")
    .click({ position: { x: 15, y: 10 } });
  await expect(frame.locator("od-month")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]?.set).toEqual({ key: "5000", followUp: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
});

test("a month is worked from the keyboard: past its ends, to the next month, and out again", async ({ page }) => {
  const { frame } = await openApp(
    page,
    app(
      '<input type="date" id="d" min="2026-10-20" max="2026-11-12" value="2026-10-01" aria-label="Follow up"><button id="after">After</button><p id="out"></p>',
      `$("#d").addEventListener("change", () => { $("#out").textContent = $("#d").value; });`,
    ),
  );
  const month = frame.locator("od-month");
  await frame.locator("#d").focus();
  await page.keyboard.press("Alt+ArrowDown");
  // Before the first day that can be picked: it starts there, and doesn't go back past it.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("PageDown");
  await page.keyboard.press("Enter");
  await expect(frame.locator("#out")).toHaveText("2026-11-12");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(month).toHaveCount(1);
  for (let i = 0; i < 6 && (await month.count()); i++) await page.keyboard.press("Tab");
  await expect(month).toHaveCount(0);
});

test("a date opens a month in the App's look, and is set by a day or by typing", async ({ page }) => {
  const { frame } = await openApp(
    page,
    app(
      '<input type="date" id="d" value="2026-10-07" min="2026-10-05" aria-label="Follow up"><p id="out"></p>',
      `$("#d").addEventListener("change", () => { $("#out").textContent = $("#d").value; });`,
    ),
  );
  await frame.locator("#d").click({ position: { x: 20, y: 10 } });
  const month = frame.locator("od-month");
  await expect(month).toHaveCount(1);
  const box = (await month.boundingBox()) as { x: number; y: number; width: number; height: number };
  // October 2026 begins on a Thursday: the 15th is the third row's fourth day.
  await page.mouse.click(box.x + 12 + (244 / 7) * 3.5, box.y + 12 + 38 + 26 + 34 * 2 + 16);
  await expect(frame.locator("#out")).toHaveText("2026-10-15");
  await expect(month).toHaveCount(0);
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(frame.locator("#out")).toHaveText("2026-10-16");
  await expect(frame.locator("#d")).toBeFocused();
});

test("the ring an App doesn't draw itself has the colour of the words beside it", async ({ page }) => {
  const dark = `background:${INK};color:${PAPER}`;
  const { frame } = await openApp(
    page,
    app(
      `<button id="first" style="${dark}">First</button><div style="${dark};padding:20px"><button id="second">Second</button></div>`,
      "",
    ),
  );
  const ring = (id: string) => frame.locator(id).evaluate((b) => getComputedStyle(b).outlineColor);
  await frame.locator("#first").focus();
  expect(await ring("#first")).toBe(INK);
  await tab(page);
  await expect(frame.locator("#second")).toBeFocused();
  expect(await ring("#second")).toBe(PAPER);
});

test("a hint shows at once, by pointer and by keyboard, and a title is shown the same way", async ({ page }) => {
  const { frame } = await openApp(
    page,
    app(
      `<svg width="200" height="40"><rect id="mark" x="10" y="10" width="20" height="20" data-hint="May 2025&#10;42 tickets"/><g id="old"><title>An older way</title><rect x="100" y="10" width="20" height="20"/></g></svg><button id="t" title="A title">T</button><button id="k" data-hint="By keyboard">K</button>`,
      "",
    ),
  );
  const hint = frame.locator("od-hint");
  await frame.locator("#mark").hover();
  await expect(hint).toHaveCount(1, { timeout: 250 });
  await frame.locator("#old rect").hover();
  await expect(hint).toHaveCount(1);
  expect(await frame.locator("#old title").count()).toBe(0);
  await frame.locator("#t").hover();
  await expect(frame.locator("#t")).not.toHaveAttribute("title", /.+/);
  await page.mouse.move(600, 500);
  await expect(hint).toHaveCount(0);
  // Given back as they were.
  await expect(frame.locator("#t")).toHaveAttribute("title", "A title");
  expect(await frame.locator("#old title").textContent()).toBe("An older way");
  await tab(page);
  await tab(page);
  await expect(frame.locator("#k")).toBeFocused();
  await expect(hint).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);
});

test("a hint comes back after a scroll, stays away after a press, and a searched menu stays by its select", async ({
  page,
}) => {
  const plans = Array.from({ length: 30 }, (_, i) => `<option>Plan ${i + 1}</option>`).join("");
  const { frame } = await openApp(
    page,
    app(
      `<button id="k" data-hint="Forty tickets" style="display:block;margin-top:300px;width:300px;height:300px">K</button><select id="s" style="margin-top:150px;height:36px" aria-label="Plan">${plans}</select><div style="height:900px"></div>`,
      "",
    ),
  );
  const hint = frame.locator("od-hint");
  const mark = (await frame.locator("#k").boundingBox()) as { x: number; y: number };
  await page.mouse.move(mark.x + 100, mark.y + 150);
  await expect(hint).toHaveCount(1);
  await page.mouse.wheel(0, 60);
  await expect(hint).toHaveCount(0);
  // It stays away for as long as the hand is still.
  await page.waitForTimeout(300);
  await expect(hint).toHaveCount(0);
  await page.mouse.move(mark.x + 104, mark.y + 152);
  await expect(hint).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(mark.x + 110, mark.y + 156);
  await page.waitForTimeout(100);
  await expect(hint).toHaveCount(0);
  // No room under it for a list: it opens over the select, and is right over it however short the list gets.
  await frame.locator("#s").click();
  const edge = async () => {
    const menu = (await frame.locator("od-menu").boundingBox()) as { y: number; height: number };
    return Math.round(((await frame.locator("#s").boundingBox()) as { y: number }).y - menu.y - menu.height);
  };
  await expect.poll(edge).toBe(6);
  await page.keyboard.type("27");
  await expect.poll(edge).toBe(6);
});

test("a label opens its field's own menu and month, and nothing of the press is left for the browser's", async ({
  page,
}) => {
  const { frame } = await openApp(
    page,
    app(
      `<label id="round">Give it to <select id="a"><option>Maya</option><option>Sam</option></select></label>
      <label id="apart" for="b">Another <button type="button" id="help">Help</button></label>
      <select id="b"><option>One</option><option>Two</option></select>
      <label id="day">Chase on <input type="date" id="c"></label>`,
      `window.reached = []; for (const s of document.querySelectorAll("select")) s.addEventListener("click", (e) => window.reached.push(e.defaultPrevented));`,
    ),
  );
  const menu = frame.locator("od-menu");
  const reached = () => frame.locator("body").evaluate(() => (window as unknown as { reached: boolean[] }).reached);
  const at = { position: { x: 4, y: 6 } };
  for (const [label, field] of [
    ["round", "a"],
    ["apart", "b"],
  ] as const) {
    await frame.locator(`#${label}`).click(at);
    await expect(menu).toHaveCount(1);
    expect(await reached()).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    // Back on the field, with no keyboard's ring for a hand's press.
    await expect(frame.locator(`#${field}`)).toBeFocused();
    await frame.locator(`#${label}`).click(at);
    await expect(menu).toHaveCount(1);
    await frame.locator(`#${label}`).click(at);
    await expect(menu).toHaveCount(0);
  }
  await frame.locator("#round").click(at);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(frame.locator("#a")).toHaveValue("Sam");
  // What has a use of its own in a label keeps it.
  await frame.locator("#help").click();
  await expect(menu).toHaveCount(0);
  // A screen reader's press and a script's are a click and no more.
  await frame.locator("#b").evaluate((s) => (s as HTMLSelectElement).click());
  await expect(menu).toHaveCount(1);
  expect(await reached()).toEqual([true]);
  await page.keyboard.press("Escape");
  await frame.locator("#b").evaluate((s) => (s as HTMLSelectElement).showPicker());
  await expect(menu).toHaveCount(1);
  await page.keyboard.press("Escape");
  await frame.locator("#day").click(at);
  await expect(frame.locator("od-month")).toHaveCount(1);
  await frame.locator("#day").click(at);
  await expect(frame.locator("od-month")).toHaveCount(1);
});

test("what opens beside a field has its corners: square by a square one, round by one without a border", async ({
  page,
}) => {
  const { frame } = await openApp(
    page,
    app(
      '<select id="square" style="border:1px solid;border-radius:0"><option>One</option></select><select id="bare" style="border:0"><option>One</option></select>',
      "",
    ),
  );
  for (const [id, corner] of [
    ["square", "0px"],
    ["bare", "10px"],
  ] as const) {
    await frame.locator(`#${id}`).click();
    const menu = frame.locator("od-menu");
    await expect(menu).toHaveCount(1);
    expect(await menu.evaluate((m) => (m as HTMLElement).style.getPropertyValue("--od-corner"))).toBe(corner);
    await page.keyboard.press("Escape");
  }
});

test("a mark out of sight says what it is once the keyboard gets to it", async ({ page }) => {
  const { frame } = await openApp(
    page,
    app(
      '<button id="a">A</button><div style="height:2000px"></div><button id="b" data-hint="Forty tickets">B</button>',
      "",
    ),
  );
  await frame.locator("#a").focus();
  await tab(page);
  await expect(frame.locator("#b")).toBeFocused();
  await page.waitForTimeout(300);
  const hint = (await frame.locator("od-hint").boundingBox()) as { y: number; height: number };
  const mark = (await frame.locator("#b").boundingBox()) as { y: number; height: number };
  expect(Math.min(Math.abs(mark.y - hint.y - hint.height), Math.abs(hint.y - mark.y - mark.height))).toBeLessThan(16);
});

test.describe("what's said of a change", () => {
  test("a change that's kept says so and can be undone", async ({ page }) => {
    const { frame, saved } = await openApp(page, LIST);
    await frame.locator("#rows button").first().click();
    await expect(frame.locator("#rows b").first()).toHaveText("Maya");
    const notice = frame.locator("od-notice");
    await expect(notice).toHaveCount(1);
    const box = (await notice.boundingBox()) as { x: number; y: number; width: number; height: number };
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    await page.mouse.click(box.x + box.width - 30, box.y + box.height / 2);
    await expect(frame.locator("#rows b").first()).toHaveText("no one");
    expect(saved.map((s) => [s.set.ownerId, s.set.status])).toEqual([
      [PEOPLE[0]?.id, "Taking it"],
      [null, null],
    ]);
  });

  test("one that isn't kept says so, and is tried again", async ({ page }) => {
    let fail = true;
    const { frame, saved } = await openApp(page, LIST, { refuse: () => (fail ? "Failed to fetch" : null) });
    await frame.locator("#rows button").first().click();
    const notice = frame.locator("od-notice");
    await expect(notice).toHaveCount(1);
    await expect(frame.locator("#rows b").first()).toHaveText("no one");
    expect(saved).toHaveLength(0);
    fail = false;
    const box = (await notice.boundingBox()) as { x: number; y: number; width: number; height: number };
    await page.mouse.click(box.x + box.width - 75, box.y + box.height / 2);
    await expect(frame.locator("#rows b").first()).toHaveText("Maya");
  });

  test("what several presses changed is undone one press at a time, and what someone else has changed since stays", async ({
    page,
  }) => {
    const { frame, saved, other } = await openApp(
      page,
      app(
        '<button id="all">Take two</button><button id="one">Take the third</button><p id="n"></p>',
        `opendash.query("q_queue", (q) => { if (q.status !== "ok" || q.work.status !== "ok") return;
  const take = (i) => q.work.set(q.rows[i].id, { ownerId: q.work.me });
  $("#all").onclick = async () => { await take(0); await take(1); };
  $("#one").onclick = () => take(2);
  $("#n").textContent = q.rows.slice(0, 3).map((r) => q.work.of(r.id).owner ?? "-").join(" "); });`,
      ),
    );
    const undo = async () => {
      const box = (await frame.locator("od-notice").boundingBox()) as {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      await page.mouse.click(box.x + box.width - 30, box.y + box.height / 2);
    };
    await frame.locator("#all").click();
    await expect(frame.locator("#n")).toHaveText("Maya Maya -");
    await frame.locator("#one").click();
    await expect(frame.locator("#n")).toHaveText("Maya Maya Maya");
    // Pressed a moment apart, they're still two things done.
    await undo();
    await expect(frame.locator("#n")).toHaveText("Maya Maya -");
    await frame.locator("#all").click();
    await frame.locator("#one").click();
    await expect(frame.locator("#n")).toHaveText("Maya Maya Maya");
    // Bob takes it over before Undo is pressed: it's his.
    const third = String(saved.at(-1)?.set.key);
    other(third, { ownerId: PEOPLE[1]?.id ?? null });
    const before = saved.length;
    await undo();
    await expect(frame.locator("#n")).toHaveText("Maya Maya Bob");
    expect(saved).toHaveLength(before);
  });

  test("a problem is said once and stays as it is, with nothing drawn again", async ({ page }) => {
    await page.clock.install();
    const { frame } = await openApp(page, LIST, { refuse: () => "It's locked." });
    await frame.locator("#rows button").first().click();
    const notice = frame.locator("od-notice");
    await expect(notice).toHaveCount(1);
    await notice.evaluate((n) => Object.assign(n, { first: true }));
    await page.clock.runFor(30_000);
    expect(await notice.evaluate((n) => (n as never as { first?: boolean }).first)).toBe(true);
  });

  test("a list that couldn't change says so, and stops saying it once it has", async ({ page }) => {
    const definition = structuredClone(manifest) as Definition;
    const { frame } = await openApp(
      page,
      app(
        '<button id="b">Ask</button><button id="ok">Clear</button><p id="n"></p>',
        `const q = opendash.query("q_queue", (a) => { if (a.status === "ok") $("#n").textContent = a.rows.length; }); $("#b").onclick = () => q.ask({ search: "no" }); $("#ok").onclick = () => q.ask({ search: undefined });`,
      ),
      { definition, answers: (ask) => ((ask as { search?: string }).search ? "It can't be searched." : answer(ask)) },
    );
    await expect(frame.locator("#n")).not.toBeEmpty();
    await frame.locator("#b").click();
    await expect(frame.locator("od-notice")).toHaveCount(1);
    await frame.locator("#ok").click();
    await expect(frame.locator("od-notice")).toHaveCount(0);
  });
});

test.describe("the person's place, when the page writes itself again", () => {
  test("the focus stays on what they pressed, or goes on to the next when it's gone", async ({ page }) => {
    const { frame, saved } = await openApp(page, LIST);
    await frame.locator("#who").focus();
    await tab(page);
    await expect(frame.locator("#rows button").first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(frame.locator("#rows b").first()).toHaveText("Maya");
    // Its button went with the ticket: the focus is the next thing's in that row, not the page's.
    await expect(frame.locator("#rows input").first()).toBeFocused();
    // Each listener the page adds as it writes is there once: one press, one save.
    await frame.locator("#rows button").first().click();
    await expect(frame.locator("#rows b").nth(1)).toHaveText("Maya");
    expect(saved).toHaveLength(2);
  });

  test("words half typed stay, with the cursor where it was", async ({ page }) => {
    const { frame } = await openApp(page, LIST, { slow: () => 400 });
    await frame.locator("#rows button").first().click();
    const note = frame.locator("#rows input").nth(2);
    await note.fill("half a th");
    await page.keyboard.press("ArrowLeft");
    await expect(frame.locator("#rows b").first()).toHaveText("Maya");
    await expect(note).toHaveValue("half a th");
    await expect(note).toBeFocused();
    await page.keyboard.type("x");
    await expect(note).toHaveValue("half a txh");
  });
});

test.describe("words half typed, when the rows change places", () => {
  for (const key of [true, false])
    test(`they go with their own record, ${key ? "by the key it carries" : "or by its words where it carries none"}`, async ({
      page,
    }) => {
      const { frame } = await openApp(page, TURNING(key));
      await frame.locator("#rows input").first().fill("for Acme");
      await turn(frame);
      await expect(frame.locator("#rows b").first()).toHaveText("Beta");
      await expect(frame.locator("#rows input").first()).toHaveValue("");
      await expect(frame.locator("#rows input").nth(1)).toHaveValue("for Acme");
      await expect(frame.locator("#rows input").nth(1)).toBeFocused();
      // The record gone, they're put in no other's, and not lost without a word.
      await frame.locator("#rows input").nth(1).fill("more for Acme");
      await turn(frame, [["3", "Cedar"]]);
      await expect(frame.locator("#rows b").first()).toHaveText("Cedar");
      await expect(frame.locator("#rows input")).toHaveValue("");
      await expect(frame.locator("#rows input")).not.toBeFocused();
      await expect(frame.locator("od-notice")).toHaveCount(1);
    });
});

test("nothing is saved by a box a script ticks, nor by what's drawn for an answer", async ({ page }) => {
  const { frame, saved } = await openApp(
    page,
    app(
      '<label><input type="checkbox" id="c">Mine</label><p id="n"></p>',
      `let drawn = 0; opendash.query("q_queue", (q) => { if (q.status !== "ok" || q.work.status !== "ok") return;
  $("#c").onchange = () => q.work.set(q.rows[0].id, { ownerId: q.work.me }); $("#n").textContent = ++drawn + " " + (q.work.of(q.rows[0].id).owner ?? "no one");
  if (drawn === 1) $("#c").click(); if (q.work.of(q.rows[0].id).owner) q.work.set(q.rows[1].id, { ownerId: q.work.me }); });`,
    ),
  );
  await expect(frame.locator("#n")).toContainText("no one");
  await page.waitForTimeout(300);
  expect(saved).toEqual([]);
  await frame.locator("#c").click();
  await expect(frame.locator("#n")).toContainText("Maya");
  await page.waitForTimeout(300);
  expect(saved).toHaveLength(1);
});

test("a side panel opens over the page, holds the focus, and closes with a press beside it", async ({ page }) => {
  const { frame } = await openApp(
    page,
    app(
      '<button id="b">Open</button><dialog id="d" data-side aria-label="Ticket"><h2>Ticket</h2><select id="s"><option>One</option><option>Two</option></select></dialog>',
      `$("#b").onclick = () => $("#d").showModal();`,
    ),
  );
  await frame.locator("#b").click();
  const panel = frame.locator("#d");
  await expect(panel).toBeVisible();
  await expect.poll(async () => Math.round(((await panel.boundingBox()) as { x: number; width: number }).x)).toBe(840);
  // A select inside it opens over it, and Escape there closes the menu alone.
  await frame.locator("#s").click();
  await expect(frame.locator("#d od-menu")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(frame.locator("od-menu")).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.mouse.click(200, 400);
  await expect(panel).toBeHidden();
  if (page.context().browser()?.browserType().name() !== "webkit") await expect(frame.locator("#b")).toBeFocused();
});

test.describe("the check uses the page", () => {
  const messages = async (page: Page, body: string, script: string, opts: Parameters<typeof openApp>[2] = {}) => {
    const desk = await openApp(page, app(body, script), opts);
    const { findings, picture } = await desk.probe();
    return {
      desk,
      picture,
      used: findings.filter((f) => f.kind === "use").map((f) => f.message),
      all: findings.map((f) => f.message).join("\n"),
    };
  };

  test("a press that fails is said with its words and why, and nothing is saved by trying", async ({ page }) => {
    const { used, desk, picture } = await messages(
      page,
      '<div id="months"><button data-month="2026-05">May</button><button data-month="2026-06">June</button></div><h2 id="h">All</h2><ul id="rows"></ul>',
      `const q = opendash.query("q_queue", (a) => { if (a.status === "ok") $("#rows").innerHTML = html\`\${a.rows.slice(0, 3).map((r) => html\`<li>\${r.subject} <button data-take="\${r.id}">Take it</button></li>\`)}\`;
  for (const b of document.querySelectorAll("[data-take]")) b.onclick = () => a.work.set(b.dataset.take, { ownerId: a.work.me }); });
for (const b of document.querySelectorAll("#months button")) b.onclick = () => { $("#h").textContent = b.textContent; q.ask({ search: b.dataset.month }); };`,
      { answers: (ask) => (ask.search ? "This list can't be searched." : answer(ask)) },
    );
    // One of the two months is enough: they do the same.
    expect(used).toEqual([
      "Pressing “May” failed: q_queue said “This list can't be searched.”, and the page went on showing what it had before.",
    ]);
    expect(picture).toMatch(/^data:image\/jpeg/);
    expect(desk.saved).toEqual([]);
  });

  test("a press that does nothing is said, and one already chosen isn't tried", async ({ page }) => {
    const { used } = await messages(
      page,
      '<p id="n"></p><div id="a"><button>Export</button></div><div id="b"><button aria-pressed="true">All</button></div><div id="c"><button>More</button></div>',
      `opendash.query("q_queue", (a) => { $("#n").textContent = a.status; }); $("#c button").onclick = () => { $("#n").textContent += "."; };`,
    );
    expect(used).toEqual(["Pressing “Export” does nothing that can be seen."]);
  });

  test("buttons side by side are each tried, one in a drawing too, and what has no answer in time ends it", async ({
    page,
  }) => {
    const { used, picture } = await messages(
      page,
      `<div id="a"><button>Export</button><button>Find</button></div><input id="f" aria-label="Find"><svg width="200" height="40"><g role="button" id="g" data-hint="A bar"><rect width="200" height="40"/></g></svg><div id="c"><button>Slow</button><button>Never tried</button></div><p id="n"></p>`,
      `const q = opendash.query("q_queue", (a) => { $("#n").textContent = a.status; }); $("#a button:last-child").onclick = () => $("#f").focus(); $("#g").addEventListener("click", () => { $("#n").textContent += "."; }); $("#c button").onclick = () => q.ask({ search: "slow" });`,
      {
        slowQuery: (() => {
          let n = 0;
          return () => (n++ ? 6000 : 0);
        })(),
      },
    );
    expect(used).toEqual([
      "Pressing “Export” does nothing that can be seen.",
      "Pressing “Slow” had no answer after 3 seconds, and the rest wasn't tried.",
    ]);
    expect(picture).toMatch(/^data:image\/jpeg/);
  });

  test("a drawing that says nothing when pointed at is said, one with hints isn't, and labels on each other are", async ({
    page,
  }) => {
    const bars = (hint: string) =>
      [0, 1, 2].map((i) => `<rect x="${i * 60}" y="10" width="50" height="40"${hint}/>`).join("");
    const { used, all } = await messages(
      page,
      `<svg class="quiet" role="img" aria-label="Waiting by plan" width="200" height="60">${bars("")}</svg>
<svg class="says" role="img" aria-label="By month" width="200" height="60">${bars(' data-hint="May&#10;4"')}</svg>
<div style="position:relative;height:20px"><span style="position:absolute;left:0">0 days</span><span style="position:absolute;left:30px">1 day</span><span style="position:absolute;left:300px">a week</span></div>
<p id="n"></p>`,
      `opendash.query("q_queue", (a) => { $("#n").textContent = a.status; });`,
    );
    expect(used).toEqual([
      "A drawing says nothing when pointed at: “Waiting by plan”. Put data-hint on its marks: what each is, and its figures.",
    ]);
    expect(all).toContain("The labels “0 days” and “1 day” lie on each other at 1280px");
    expect(all).not.toContain("a week");
  });
});
