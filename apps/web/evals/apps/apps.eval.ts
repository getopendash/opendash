import { PICTURE_PREFIX } from "@opendash/apps/protocol";
import { expect, test } from "@playwright/test";
import { openApp, PEOPLE } from "./desk";
import { countPage } from "./measure";
import { manifest } from "./tickets";

const app = (body: string, top = "", before = "") => ({
  "/App.tsx": `import { Chart, DataGrid, Source, useQuery, useRecord, useWork, Value } from "@opendash/app";
import { useEffect, useRef } from "react";
${before}
void [Chart, DataGrid, Source, useQuery, useRecord, useWork, Value, useEffect, useRef];
export default function App() {
  ${top}
  return (<main style={{ padding: 16 }}>${body}</main>);
}
`,
});

/** A queue drawn as cards of the App's own, each with a button that takes the ticket. */
const CARDS = app(
  `<ul>{q.rows.slice(0, 4).map((row) => {
    const now = work.of(row.id);
    return (
      <li key={String(row.id)}>
        <h2>{row.subject}</h2>
        <p data-testid={"with-" + row.id}>{now.owner ?? "no one"} · {now.status ?? "waiting"}</p>
        {work.canWork ? <button type="button" onClick={() => work.set(row.id, { ownerId: work.me, status: work.statuses[0] })}>Take {String(row.id)}</button> : null}
      </li>
    );
  })}</ul>{work.error ? <p role="alert">{work.error}</p> : null}<DataGrid query="q_queue" />`,
  `const q = useQuery("q_queue"); const work = useWork(q);`,
);

test.describe("work, from a piece the App drew itself", () => {
  test("a card's button gives the ticket to the person who pressed it, and the table beside it agrees", async ({
    page,
  }) => {
    const desk = await openApp(page, CARDS);
    await expect(desk.frame.getByTestId("with-5000")).toHaveText("no one · waiting");
    await desk.frame.getByRole("button", { name: "Take 5000" }).click();
    await expect(desk.frame.getByTestId("with-5000")).toHaveText("Maya · Taking it");
    expect(desk.saved).toEqual([
      { section: "q_queue", set: { key: "5000", ownerId: PEOPLE[0]?.id, status: "Taking it" } },
    ]);
    await expect(desk.frame.locator(".od-tr").first()).toContainText("Maya");
  });

  test("a page never changes a record by itself: not as it opens, not on a timer, not with a press it made up", async ({
    page,
  }) => {
    const desk = await openApp(
      page,
      app(
        `<button type="button" ref={me} onClick={() => work.set(5001, { note: "made up" })}>Take</button><p role="status">{work.error}</p>`,
        `const q = useQuery("q_queue"); const work = useWork(q); const me = useRef<HTMLButtonElement>(null);
  useEffect(() => { void work.set(5000, { status: "Done" }); }, [work.status]);
  useEffect(() => { const t = setInterval(() => { void work.set(5002, { note: "timer" }); me.current?.click(); }, 200); return () => clearInterval(t); }, []);`,
      ),
    );
    await expect(desk.frame.getByRole("status")).toHaveText(/something you press/);
    await page.waitForTimeout(800);
    expect(desk.saved).toEqual([]);
  });

  test("nor on a timer just after something was pressed; and one press may change several, one after another", async ({
    page,
  }) => {
    const desk = await openApp(
      page,
      app(
        `<button type="button" onClick={async () => { for (const row of q.rows.slice(0, 3)) await work.set(row.id, { ownerId: work.me }); }}>Take three</button>
<label>Say why <textarea onBlur={(e) => work.set(5003, { note: e.target.value })} /></label>`,
        `const q = useQuery("q_queue"); const work = useWork(q);
  useEffect(() => { const t = setInterval(() => { void work.set(5009, { note: "timer" }); }, 50); return () => clearInterval(t); }, []);`,
      ),
      { slow: () => 60 },
    );
    await desk.frame.getByRole("button", { name: "Take three" }).click();
    await expect.poll(() => desk.saved.length).toBe(3);
    await desk.frame.getByLabel("Say why").fill("They asked twice");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(500);
    expect(desk.saved.map((s) => s.set.key)).toEqual(["5000", "5001", "5002", "5003"]);
  });

  test("a hook turned to another list shows that list's work, never the last one's", async ({ page }) => {
    const desk = await openApp(
      page,
      app(
        `<button type="button" onClick={() => setAt("q_refunds")}>Refunds</button><p role="status">{work.status}: {work.of(5000).note ?? "nothing"}</p>`,
        `const [at, setAt] = useState<"q_queue" | "q_refunds">("q_queue"); const q = useQuery(at); const work = useWork(q);`,
        `import { useState } from "react";`,
      ),
      {
        had: { tickets: { "5000": { note: "about the ticket" } }, refunds: { "5001": { note: "another" } } },
        slowQuery: (q) => (q === "q_refunds" ? 500 : 0),
      },
    );
    await expect(desk.frame.getByRole("status")).toHaveText("ok: about the ticket");
    await desk.frame.getByRole("button", { name: "Refunds" }).click();
    // Nor while the other list is still on its way: a change made then would land on a ticket.
    await expect(desk.frame.getByRole("status")).not.toContainText("about the ticket", { timeout: 300 });
    await expect(desk.frame.getByRole("status")).toHaveText("ok: nothing");
  });

  test("the 201st record on a page has its work too", async ({ page }) => {
    const desk = await openApp(
      page,
      app(
        `<p role="status">{q.rows.length}: {work.of(5240).status ?? "nothing"}</p><button type="button" onClick={() => work.set(5241, { status: "Taking it" })}>Take</button><p data-testid="next">{work.of(5241).status ?? "nothing"}</p>`,
        `const q = useQuery("q_long"); const work = useWork(q);`,
      ),
      { had: { tickets: { "5240": { status: "Taking it" } } } },
    );
    await expect(desk.frame.getByRole("status")).toHaveText("250: Taking it");
    await desk.frame.getByRole("button", { name: "Take" }).click();
    await expect(desk.frame.getByTestId("next")).toHaveText("Taking it");
  });

  test("two changes answered out of order both stay", async ({ page }) => {
    const desk = await openApp(page, CARDS, { slow: (set) => (set.key === "5000" ? 1500 : 20) });
    await desk.frame.getByRole("button", { name: "Take 5000" }).click();
    await desk.frame.getByRole("button", { name: "Take 5001" }).click();
    await expect(desk.frame.getByTestId("with-5001")).toHaveText("Maya · Taking it");
    // The first one's answer, from before the second was made, is still on its way.
    await expect(desk.frame.getByTestId("with-5000")).toHaveText("no one · waiting");
    await expect(desk.frame.getByTestId("with-5000")).toHaveText("Maya · Taking it");
    await page.waitForTimeout(100);
    expect(await desk.frame.getByTestId("with-5001").textContent()).toBe("Maya · Taking it");
  });

  test("someone who only reads sees who has what, and no way to change it", async ({ page }) => {
    const desk = await openApp(page, CARDS, { canWork: false });
    await expect(desk.frame.getByTestId("with-5000")).toBeVisible();
    await expect(desk.frame.getByRole("button", { name: /^Take/ })).toHaveCount(0);
    await desk.frame.locator(".od-tr").first().click();
    await expect(desk.frame.locator(".od-work-select")).toHaveCount(0);
  });
});

test.describe("the table", () => {
  const TABLE = app(
    `<DataGrid query="q_queue" columns={[{ column: "subject" }, { column: "priority" }, { column: "waiting_days", label: "Waiting" }]} />`,
  );
  for (const width of [1280, 1000]) {
    test(`reads as a list at ${width}px: every subject whole, no controls until a row is picked`, async ({ page }) => {
      const desk = await openApp(page, TABLE, { width });
      await expect(desk.frame.locator(".od-tr").first()).toBeVisible();
      const counts = await desk.frame.evaluate(countPage);
      expect(counts).toMatchObject({ cut: 0, controls: 0, sources: 1 });
      await desk.frame.locator(".od-tr").nth(1).click();
      await expect(desk.frame.locator(".od-tr").nth(1).locator("select")).toHaveCount(2);
      await expect(desk.frame.locator(".od-tr select")).toHaveCount(2);
    });
  }

  test("a note is changed only by writing it, and what's being written outlives another save", async ({ page }) => {
    const note = "Called them\nBack on Monday";
    const desk = await openApp(page, TABLE, { had: { tickets: { "5000": { note } } }, slow: () => 400 });
    const row = desk.frame.locator(".od-tr").first();
    await row.click({ position: { x: 60, y: 10 } });
    // Passed through with the keyboard: its two lines stay two lines.
    await row.getByLabel("Note on 5000").focus();
    await page.keyboard.press("Tab");
    await page.waitForTimeout(100);
    expect(desk.saved).toEqual([]);
    // Written while a follow-up is being saved: still there when that comes back, then saved itself.
    await row.getByLabel("Note, follow-up and history of 5000").click();
    const card = desk.frame.locator(".od-work-card");
    await card.getByLabel("Follow up on 5000").fill("2026-10-12");
    await card.getByLabel("Note on 5000").fill("Refund sent");
    await expect.poll(() => desk.saved.length).toBe(1);
    await page.waitForTimeout(600);
    await expect(card.getByLabel("Note on 5000")).toHaveValue("Refund sent");
    await page.keyboard.press("Tab");
    await expect.poll(() => desk.saved.at(-1)?.set).toEqual({ key: "5000", note: "Refund sent" });
    // Changed back before that came home: the last word is the one kept.
    await card.getByLabel("Note on 5000").fill("Refund held");
    await page.keyboard.press("Tab");
    await card.getByLabel("Note on 5000").fill("Refund sent");
    await page.keyboard.press("Tab");
    await expect
      .poll(() => desk.saved.map((s) => s.set.note))
      .toEqual([undefined, "Refund sent", "Refund held", "Refund sent"]);
    await page.waitForTimeout(500);
    await expect(card.getByLabel("Note on 5000")).toHaveValue("Refund sent");
  });

  test("on a phone its pinned columns scroll with the rest, and never cover the data", async ({ page }) => {
    const desk = await openApp(page, app(`<DataGrid query="q_queue" />`), { width: 390 });
    const cell = await desk.frame
      .locator('.od-tr [data-od-col="Subject"], .od-tr .od-td:nth-child(2)')
      .first()
      .boundingBox();
    const top = await desk.frame.evaluate(
      ([x, y]) => document.elementFromPoint(x as number, y as number)?.closest(".od-pin") === null,
      [(cell?.x ?? 0) + 30, (cell?.y ?? 0) + 10],
    );
    expect(top).toBe(true);
  });

  test("however many columns it has, who has a ticket stays in sight and can be set", async ({ page }) => {
    const desk = await openApp(page, app(`<DataGrid query="q_queue" />`), { width: 820 });
    const table = await desk.frame.locator(".od-table, .od-grid").first().boundingBox();
    const row = desk.frame.locator(".od-tr").first();
    await row.click({ position: { x: 60, y: 10 } });
    const owner = row.getByLabel("Owner of 5000");
    const box = await owner.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((table?.x ?? 0) + (table?.width ?? 0));
    await owner.selectOption({ label: "Bob" });
    await expect.poll(() => desk.saved.length).toBe(1);
    // On top of the columns that pass under it, not behind them.
    const status = await row.getByLabel("Status of 5000").boundingBox();
    const top = await desk.frame.evaluate(
      ([x, y]) => document.elementFromPoint(x as number, y as number)?.className,
      [(status?.x ?? 0) + 20, (status?.y ?? 0) + 8],
    );
    expect(top).toContain("od-work-status");
  });

  test("a table with more than it has room for is said, by the column that's cut", async ({ page }) => {
    const desk = await openApp(page, app(`<div style={{ width: 460 }}><DataGrid query="q_all" /></div>`));
    const { findings } = await desk.probe();
    expect(findings.map((f) => f.message).join("\n")).toMatch(/"Subject" is cut short/);
  });
});

test("a source is said once, however many pieces read it", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      `<p><Value of={n.status === "ok" ? n.cell(0, "waiting") : null} /> waiting</p><Source query="q_waiting" />
<Chart query="q_week" type="bar" x="opened_week" y={["tickets"]} title="Tickets by week" /><DataGrid query="q_all" />`,
      `const n = useQuery("q_waiting");`,
    ),
  );
  await expect(desk.frame.locator(".od-source:visible")).toHaveCount(1);
});

test("a layout kept hidden takes no source line from the one in sight", async ({ page }) => {
  const desk = await openApp(
    page,
    app(
      `<section style={{ display: wide ? "block" : "none" }}><Source query="q_waiting" /></section>
<section data-testid="phone" style={{ display: wide ? "none" : "block" }}><Source query="q_week" /></section>
<button type="button" onClick={() => setWide(false)}>Phone</button>`,
      `const [wide, setWide] = useState(true); useQuery("q_waiting"); useQuery("q_week");`,
      `import { useState } from "react";`,
    ),
  );
  await expect(desk.frame.locator(".od-source:visible")).toHaveCount(1);
  await desk.frame.getByRole("button", { name: "Phone" }).click();
  await expect(desk.frame.getByTestId("phone").locator(".od-source:visible")).toHaveCount(1);
});

test("a name of its own is no use of the kit's work", async ({ page }) => {
  const { q_queue: _q, q_long: _l, q_refunds: _r, ...queries } = manifest.queries;
  const desk = await openApp(
    page,
    {
      "/App.tsx": `import { useQuery } from "@opendash/app";
// useWork(q) was here once.
const useWork = (n: number) => n + 1;
export default function App() { const q = useQuery("q_waiting"); return <p role="status">{q.status} {useWork(1)}</p>; }
`,
    },
    { definition: { ...manifest, queries } },
  );
  await expect(desk.frame.getByRole("status")).toHaveText("ok 2");
});

test.describe("the picture the analyst sees", () => {
  /** The share of a picture's points that differ from its corner: a blank page is close to none. */
  const inked = (page: import("@playwright/test").Page, picture: string) =>
    page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const on = c.getContext("2d") as CanvasRenderingContext2D;
      on.drawImage(img, 0, 0);
      const px = on.getImageData(0, 0, c.width, c.height).data;
      let ink = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (Math.abs((px[i] as number) - (px[0] as number)) + Math.abs((px[i + 2] as number) - (px[2] as number)) > 60)
          ink++;
      }
      return { width: img.width, height: img.height, ink: ink / (px.length / 4) };
    }, picture);
  const PAGE = {
    ...app(
      `<h1 className="rise">Tickets to take</h1><Chart query="q_week" type="bar" x="opened_week" y={["tickets"]} title="Tickets by week" /><DataGrid query="q_all" />`,
    ),
    "/styles.css":
      ".rise { font-size: 64px; background: black; color: white; padding: 40px; opacity: 0; animation: rise 60s ease-out both; }\n@keyframes rise { from { opacity: 0 } to { opacity: 1 } }\n",
  };

  for (const width of [1280, 390]) {
    test(`shows the page as it ends up at ${width}px: its colours, its chart, what fades in`, async ({
      page,
    }, info) => {
      const desk = await openApp(page, PAGE, { width });
      const { picture } = await desk.probe();
      expect(picture?.startsWith(PICTURE_PREFIX)).toBe(true);
      const jpeg = Buffer.from((picture ?? "").slice(PICTURE_PREFIX.length), "base64");
      await info.attach("picture", { body: jpeg, contentType: "image/jpeg" });
      const seen = await inked(page, picture ?? "");
      expect(seen.width * seen.height).toBeLessThanOrEqual(1_160_000);
      // The dark heading alone, had the fade been caught at its start, would be missing.
      expect(seen.ink).toBeGreaterThan(0.08);
    });
  }

  test("isn't taken where the analyst isn't shown one", async ({ page }) => {
    const desk = await openApp(page, PAGE, { width: 760 });
    expect((await desk.probe()).picture).toBeUndefined();
  });
});
