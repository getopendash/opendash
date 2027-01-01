import { RENEWALS_FILES, renewalsManifest } from "@opendash/apps/examples";
import { FRAME_METHODS } from "@opendash/apps/protocol";
import { expect, test } from "@playwright/test";
import { openApp } from "./desk";
import { CONNECTION } from "./tickets";

/** The App the analyst learns from, on rows of our own: what it says when things are missing, slow or broken. */
const definition = renewalsManifest(CONNECTION);
const CUSTOMER = {
  account_id: 7,
  name: "Fabrikam",
  industry: "Media",
  country: "GB",
  employee_band: "11-50",
  customer_since: "2025-04-29",
  plan: "Scale",
  per_seat: "true",
  seats: 10,
  yearly: 5000,
  discount_pct: 0,
  currency: "USD",
  renews_on: "2026-10-28",
  days_left: 21,
  people: 4,
  seen_30: 1,
  last_seen: "2026-10-01",
  quiet_days: 6,
  tickets: 3,
  open_tickets: 1,
  oldest_open_days: 40,
  rating: null,
  ratings: 0,
  failed_payments: 0,
  unpaid_invoices: 1,
  today: "2026-10-07",
};
const STORY = [
  ["t1", "ticket", "2026-08-28", null, "How do I add seats?", "open", "normal", null],
  ["i1", "invoice", "2026-09-01", "2027-09-01", "Invoice", "open", "USD", 6000],
  ["u1", "person", "2025-05-01", "2026-10-01", "An admin", "joined", "admin", null],
].map(([id, kind, at, until, label, state, detail, amount]) => ({
  id,
  account_id: 7,
  kind,
  at,
  until,
  label,
  state,
  detail,
  rating: null,
  amount,
}));
const DATES = new Set(["customer_since", "renews_on", "last_seen", "today", "at", "until"]);
const wire = (names: string[], rows: Record<string, unknown>[], key?: string) => ({
  asOf: "2026-10-07T08:00:00.000Z",
  dataset: "t",
  truncated: false,
  hidden: [],
  ...(key ? { key } : {}),
  columns: names.map((name) => {
    const values = rows.map((r) => (r[name] ?? null) as string | number | null);
    const kind = DATES.has(name) ? "date" : values.some((v) => typeof v === "number") ? "number" : "text";
    return { name, kind: kind as "date" | "number" | "text", values };
  }),
  rowCount: rows.length,
  total: rows.length,
});
const answers =
  (customers: Record<string, unknown>[], story: Record<string, unknown>[] | string = STORY) =>
  ({ query }: { query: string }) => {
    if (query === "q_soon")
      return wire(["worth", "customers"], [{ worth: customers.length ? 5000 : null, customers: customers.length }]);
    if (query === "q_story") return typeof story === "string" ? story : wire(Object.keys(STORY[0] as object), story);
    return wire(Object.keys(CUSTOMER), customers, "account_id");
  };

test.describe("the App the analyst learns from", () => {
  test("says what's open before the customer's history is in, and in the same order after", async ({ page }) => {
    const desk = await openApp(page, RENEWALS_FILES, {
      definition,
      early: true,
      answers: answers([CUSTOMER]),
      slowQuery: (q) => (q === "q_story" ? 1500 : 0),
    });
    const steps = desk.frame.locator("#next h4");
    await expect(desk.frame.locator("#say")).toContainText("Their ticket has waited 40 days.");
    await expect(steps.first()).toHaveText("Settle the open invoice first");
    await expect(desk.frame.locator("#say")).toContainText("Their ticket “How do I add seats?” has waited 40 days.");
    await expect(steps.first()).toHaveText("Settle the open invoice first");
    await expect(desk.frame.locator("#next li").first()).toContainText("6,000");
    expect(await desk.said(FRAME_METHODS.error)).toEqual([]);
  });

  test("says when a history didn't load, and what's open all the same", async ({ page }) => {
    const desk = await openApp(page, RENEWALS_FILES, {
      definition,
      early: true,
      answers: answers([CUSTOMER], "The warehouse didn't answer."),
    });
    await expect(desk.frame.locator("#story")).toContainText("Their history didn't load");
    await expect(desk.frame.locator("#story").getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(desk.frame.locator("#say")).toContainText("Their ticket has waited 40 days.");
  });

  test("says so when there's nothing to renew", async ({ page }) => {
    const desk = await openApp(page, RENEWALS_FILES, { definition, answers: answers([]) });
    await expect(desk.frame.locator("#when")).toHaveText("No customer pays by the year, so nothing renews.");
    expect(await desk.said(FRAME_METHODS.error)).toEqual([]);
  });
});
