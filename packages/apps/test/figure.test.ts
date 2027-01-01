// A pressed number in words, and the rows behind it: the ones that make it up, biggest first, sorted, searched and
// totalled over all of them, with nothing shown that the App shows only added up.
import { describe, expect, it } from "vitest";
import { aboutFigure, bindDrill, type Definition, figureLabel, rowsMake } from "../src/dashboard";
import { proof, SOURCE } from "./fixtures/proof";

const columns = (names: [string, string][]) => Object.fromEntries(names.map(([n, kind]) => [n, { kind }]));
const INVOICES = {
  title: "Invoices",
  key: "id",
  columns: columns([
    ["id", "number"],
    ["customer", "text"],
    ["country", "text"],
    ["issued_at", "date"],
    ["paid_usd", "number"],
    ["secret_usd", "number"],
  ]),
};
const at = { now: new Date("2026-10-15T12:00:00Z"), tz: "UTC", datasets: { invoices: INVOICES } as never };
const source = { connection: SOURCE, dataset: "invoices" };
const sales = (): Definition =>
  ({
    ...proof(),
    queries: {
      q_list: { source, filters: {}, select: ["id", "customer", "paid_usd", "issued_at"], key: "id" },
      q_month: {
        source,
        filters: {},
        measures: {
          paid: ["sum", "paid_usd"],
          average: ["avg", "paid_usd"],
          least: ["min", "paid_usd"],
          customers: ["count_distinct", "customer"],
          invoices: ["count"],
          hidden: ["sum", "secret_usd"],
        },
        by: ["issued_at:month"],
        where: [["country", "!=", "Canada"]],
      },
    },
  }) as never as Definition;
const SEPTEMBER = { issued_at_month: "2026-09-01T00:00:00.000Z" };
const rows = (ask: object) => bindDrill(sales(), "q_month", { group: SEPTEMBER, ...ask }, at);
const q = () => sales().queries.q_month as never;

describe("the rows behind a number", () => {
  it("shows what was added up right after the key, biggest first, without the rows that add nothing", () => {
    const paid = rows({ measure: "paid" });
    expect(paid.select?.slice(0, 2)).toEqual(["id", "paid_usd"]);
    expect(paid.sort).toEqual(["-paid_usd"]);
    expect(paid.where).toContainEqual(["paid_usd", "!=", 0]);
    expect(rows({ measure: "least" }).sort).toEqual(["paid_usd"]);
    expect(rows({ measure: "average" }).where).toContainEqual(["paid_usd", "is not null"]);
    // A count is every row, in no order of its own.
    expect(rows({ measure: "invoices" }).where).not.toContainEqual(["paid_usd", "!=", 0]);
  });

  it("sorts by a column that's listed and searches in those alone", () => {
    expect(rows({ measure: "paid", sort: "customer" }).sort).toEqual(["customer"]);
    expect(() => rows({ measure: "paid", sort: "-country_code" })).toThrow(/can't be sorted/);
    const found = rows({ measure: "paid", search: " north " });
    expect(found.search).toBe("north");
    expect(found.searchIn).toEqual(found.select);
  });

  it("totals the very rows it lists, in their place", () => {
    const list = rows({ measure: "paid", search: "north" });
    const total = rows({ measure: "paid", search: "north", total: true });
    expect(total).toMatchObject({ from: "invoices", measures: { figure: ["sum", "paid_usd"] }, where: list.where });
    expect(total).toMatchObject({ search: "north", searchIn: list.select });
    expect(total.select).toBeUndefined();
  });

  it("never shows, sorts by or totals a column the App shows only added up", () => {
    const hidden = rows({ measure: "hidden" });
    expect(hidden.select).not.toContain("secret_usd");
    expect(hidden.sort ?? []).not.toContain("-secret_usd");
    expect(() => rows({ measure: "hidden", sort: "-secret_usd" })).toThrow(/can't be sorted/);
    expect(() => rows({ measure: "hidden", search: "north", total: true })).toThrow(/no total of their own/);
    // Nor says which rows have one, by leaving the others out.
    expect(JSON.stringify(hidden.where)).not.toContain("secret_usd");
  });

  it("keeps to what a drill of its own lists", () => {
    const d = sales();
    Object.assign(d.queries, {
      q_ids: { source, filters: {}, select: ["id", "customer"], key: "id", where: [["country", "=", "Chile"]] },
    });
    Object.assign(d.queries.q_month as object, { drill: "q_ids" });
    const said = { drill: "q_month", filters: {}, group: SEPTEMBER, measure: "paid", value: 900, shown: "$900" };
    const list = bindDrill(d, "q_month", { group: SEPTEMBER, measure: "paid" }, at);
    expect(list.select).toEqual(["id", "customer"]);
    expect(JSON.stringify(list.where)).not.toContain("paid_usd");
    // And says the list is narrower than the number, instead of that something changed.
    expect(aboutFigure(d, said, false)).toMatchObject({
      counted: "Paid USD, added up.",
      narrowed: expect.arrayContaining(["Country is Chile"]),
    });
    expect(rowsMake(d, said, { rows: 4, figure: 700 })).toMatch(/The App says \$900: this list leaves some/);
  });

  it("refuses a measure the query doesn't have", () => {
    expect(() => rows({ measure: "made_up" })).toThrow(/doesn't measure made_up/);
    expect(() => rows({ measure: "constructor" })).toThrow(/doesn't measure constructor/);
  });
});

describe("the rows behind a total of several groups", () => {
  const mixed = () =>
    Object.assign(sales(), {
      queries: {
        ...sales().queries,
        q_mix: { source, filters: {}, measures: { paid: ["sum", "paid_usd"] }, by: ["issued_at:month", "country"] },
      },
    }) as Definition;
  const month = (m: string, country: string | null) => ({ issued_at_month: m, country });
  const ask = (more: object) => bindDrill(mixed(), "q_mix", { measure: "paid", ...more }, at);
  const of = (groups: object[]) => ask({ groups });
  const mix = () => mixed().queries.q_mix as never;
  const ADDS = ["paid_usd", "!=", 0];
  const within = (from: string, to: string) => [
    ["issued_at", ">=", `${from}T00:00:00.000Z`],
    ["issued_at", "<", `${to}T00:00:00.000Z`],
  ];

  it("are one stretch for months in a row, and a list for values", () => {
    const every = ["2026-08-01", "2026-07-01", "2026-09-01"].flatMap((m) => [month(m, "US"), month(m, "DE")]);
    expect(of(every)).toMatchObject({
      where: [ADDS],
      among: { all: [...within("2026-07-01", "2026-10-01"), ["country", "in", ["US", "DE"]]] },
    });
    // One group's stand with the query's own conditions, as they do for a number of one row.
    expect(of([month("2026-07-01", "US")])).toMatchObject({
      where: [...within("2026-07-01", "2026-08-01"), ["country", "=", "US"], ADDS],
    });
    expect(figureLabel(mix(), every as never, "paid")).toBe("Paid, Jul 2026 to Sep 2026, US or DE");
  });

  it("keep a month that's missing out, and the rows with no value in", () => {
    const gap = [month("2026-07-01", null), month("2026-09-01", null)];
    expect(of(gap)).toMatchObject({
      where: [ADDS],
      among: {
        all: [
          { any: [{ all: within("2026-07-01", "2026-08-01") }, { all: within("2026-09-01", "2026-10-01") }] },
          ["country", "is null"],
        ],
      },
    });
    expect(of([month("2026-07-01", null), month("2026-07-01", "US")]).among).toEqual({
      all: [
        ...within("2026-07-01", "2026-08-01"),
        {
          any: [
            ["country", "=", "US"],
            ["country", "is null"],
          ],
        },
      ],
    });
    // Said with the one that has no date, never as one more month.
    const dated = ["2026-07-01", "2026-08-01", "2026-09-01", null].map((m) => month(m as string, "US"));
    expect(figureLabel(mix(), dated, "paid")).toBe("Paid, Jul 2026 to Sep 2026 or (none), US");
  });

  it("are split by what they share when they aren't every combination", () => {
    // The US in four months, Germany and France in two of them.
    const some = [
      ...["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01"].map((m) => month(m, "US")),
      ...["2026-07-01", "2026-08-01"].flatMap((m) => [month(m, "DE"), month(m, "FR")]),
    ];
    expect(of(some)).toMatchObject({
      where: [ADDS],
      among: {
        all: [
          {
            any: [
              { all: [...within("2026-07-01", "2026-11-01"), ["country", "=", "US"]] },
              { all: [...within("2026-07-01", "2026-09-01"), ["country", "in", ["DE", "FR"]]] },
            ].map((x) => ({ all: expect.arrayContaining(x.all) })),
          },
        ],
      },
    });
    const two = [month("2026-07-01", "US"), month("2026-08-01", "DE")];
    expect(figureLabel(mix(), two, "paid")).toBe("Paid, 2 groups");
    const total = { drill: "q_mix", filters: {}, group: {}, groups: two, measure: "paid" } as never;
    expect(aboutFigure(mixed(), total).narrowed).toEqual(["Issued at and Country: Jul 2026 and US or Aug 2026 and DE"]);
  });

  it("are all there are, narrowed by nothing, when the App added up everything", () => {
    expect(ask({ every: true })).toMatchObject({ where: [ADDS] });
    expect(ask({ every: true }).among).toBeUndefined();
    const total = { drill: "q_mix", filters: {}, group: {}, every: true, measure: "paid" } as never;
    expect(aboutFigure(mixed(), total).narrowed).toEqual([]);
    expect(figureLabel(mix(), {}, "paid")).toBe("Paid");
  });

  it("are refused for a group that doesn't say all of itself, and for too many separate ones", () => {
    expect(() => of([month("2026-07-01", "US"), { country: "US" }])).toThrow(/Say which issued_at_month/);
    expect(() => of([month("soon", "US")])).toThrow(/takes a date/);
    expect(() => of([])).toThrow(/too many separate groups/);
    // Values go in lists a statement takes; separate months of one value each don't.
    const countries = Array.from({ length: 201 }, (_, i) => month("2026-07-01", `C${i}`));
    expect(of(countries).among).toEqual({
      all: [
        ...within("2026-07-01", "2026-08-01"),
        {
          any: [
            ["country", "in", countries.slice(0, 200).map((g) => g.country)],
            ["country", "in", ["C200"]],
          ],
        },
      ],
    });
    const apart = Array.from({ length: 150 }, (_, i) => month(new Date(Date.UTC(2000, 2 * i, 1)).toISOString(), "US"));
    expect(() => of(apart)).toThrow(/too many separate groups/);
  });
});

describe("a number in words", () => {
  const paid = { drill: "q_month", filters: {}, group: SEPTEMBER, measure: "paid", value: 424581, shown: "$424,581" };

  it("is called by its measure and its month, never by the month's first second", () => {
    expect(figureLabel(q(), SEPTEMBER, "paid")).toBe("Paid, Sep 2026");
  });

  it("says what a group is when its value is only a number", () => {
    const hours = Object.assign({}, q(), { by: ["weekday", "pay_hour", "plan"] });
    expect(figureLabel(hours, { weekday: 1, pay_hour: 12, plan: "Growth" }, "paid")).toBe(
      "Paid, weekday 1, pay hour 12, Growth",
    );
    expect(figureLabel(hours, { weekday: 1e-7 }, "paid")).toBe("Paid, weekday 1e-7");
  });

  it("says how it's counted and all that narrows it", () => {
    expect(aboutFigure(sales(), paid)).toEqual({
      counted: "Paid USD, added up. Rows where it's 0 or empty are left out.",
      narrowed: ["Issued at: Sep 2026", "Country isn't Canada"],
    });
  });

  it("says what its rows make from their own total, and how the App's differs when it does", () => {
    const say = (got: Parameters<typeof rowsMake>[2], f = paid as never) => rowsMake(sales(), f, got);
    expect(say({ rows: 994, figure: 424581.0000001 })).toBe("994 rows. Paid USD adds up to $424,581.");
    expect(say({ rows: 995, figure: 424999 })).toMatch(/adds up to 424,999\. The App says \$424,581, from an earlier/);
    // Searched, they make up a part, which is no change.
    expect(say({ rows: 12, figure: 9100, search: "north" })).toBe("12 rows with “north”. Paid USD adds up to 9,100.");
    expect(say({ rows: 994 })).toMatch(/isn't shown row by row/);
    const count = { ...paid, measure: "invoices", value: 1015, shown: "1,015" } as never;
    expect(say({ rows: 1015 }, count)).toBe("1,015 rows, each counted once.");
    expect(say({ rows: 1016 }, count)).toMatch(/The App says 1,015, from an earlier reading/);
  });
});
