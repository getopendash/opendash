import { PICTURE_PREFIX } from "@opendash/apps/protocol";
import { expect, test } from "@playwright/test";
import { openApp, PEOPLE } from "./desk";
import { countPage } from "./measure";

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
