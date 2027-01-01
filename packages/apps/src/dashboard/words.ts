// What a query's names and values are called in words: the same in a chart's axis, a pressed number's title and the list
// of the rows behind it.
import type { Grain } from "../protocol";
import type { PeriodPreset } from "./periods";

/** Words read as letters (MRR, not Mrr). */
const ACRONYMS = new Set([
  "mrr",
  "arr",
  "csat",
  "nps",
  "id",
  "sla",
  "ltv",
  "cac",
  "roi",
  "kpi",
  "url",
  "api",
  "gmv",
  "aov",
  "arpu",
  "usd",
  "eur",
  "gbp",
  "vat",
]);

/** A column's name as a label: "seat_limit" → "Seat limit", "mrr" → "MRR". */
export const human = (name: string) =>
  name
    .split("_")
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w))
    .join(" ")
    .replace(/^./, (c) => c.toUpperCase());
/** The same name inside a sentence: "net usd", and still "MRR". */
export const named = (name: string) => human(name).replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());

/** A group's value in words. */
export const groupLabel = (v: unknown) => (v === null || v === undefined ? "(none)" : v === "" ? "(empty)" : String(v));

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  this_month: "This month",
  last_month: "Last month",
  last_3_months: "Last 3 months",
  last_6_months: "Last 6 months",
  last_12_months: "Last 12 months",
  this_year: "This year",
  last_year: "Last year",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A bucket in words: short on an axis, whole in a tooltip or a table. */
export function dateLabel(iso: string, grain: Grain | undefined): { axis: string; full: string } {
  const y = iso.slice(0, 4);
  const m = MONTHS[Number(iso.slice(5, 7)) - 1] ?? "";
  const d = Number(iso.slice(8, 10));
  switch (grain) {
    case "year":
      return { axis: y, full: y };
    case "quarter":
      return {
        axis: `Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1} ${y}`,
        full: `Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1} ${y}`,
      };
    case "month":
      return { axis: `${m} ${y}`, full: `${m} ${y}` };
    case "week":
      return { axis: `${m} ${d}`, full: `Week of ${m} ${d}, ${y}` };
    default:
      return { axis: `${m} ${d}`, full: `${m} ${d}, ${y}` };
  }
}
