// The types an App's code is checked against: the runtime's public API, and ids.d.ts made from the App's definition,
// so a query or filter it doesn't have, or a column its query doesn't return, is a compile error, not an empty screen.
import { type Definition, outputKindsOf, outputsOf, withOwnDatasets } from "../dashboard/definition";
import type { Catalog, ColumnKind } from "../protocol";

/**
 * The shapes the App's API is written in, and the ids its definition fills in (idsDts): a module of types only, never
 * imported by an App's code (it imports `@opendash/app`, which re-exports what it needs).
 */
const SHARED_DTS = `declare module "@opendash/app-runtime" {
  /** The App's own ids (made from its definition). */
  export interface Ids {}
  /** Each query's row (made from its definition): a column it doesn't have is a compile error, and each has its type. */
  export interface Columns {}
  /** The queries that declare work. */
  export interface Works {}
  /**
   * A number in a row. Compare it, sort by it, add it up and put it in JSX as it is; where the data has none it is
   * null, which counts as 0 and draws nothing. It has no methods, since null has none: write it with \`format\`.
   */
  export type RowNumber = number & {
    toFixed: never; toLocaleString: never; toString: never; toPrecision: never; toExponential: never;
  };
  type Of<K extends string> = Ids extends { [P in K]: infer V } ? V & string : string;
  export type QueryId = Of<"queries">;
  export type FilterId = Of<"filters">;
  export interface CellSource { kind: "query"; requestId: string; dataset: string; column: string; row: number; key?: string | number; keyColumn?: string }
  export interface Cell { kind: "cell"; value: number | string | null; source: CellSource }
  export interface Result {
    status: "loading" | "ok" | "error"; error?: string; rowCount: number; total: number; truncated: boolean; hidden: string[];
    key?: string; pastEnd?: boolean; asOf?: string; columns: { name: string; kind: "number" | "text" | "date" }[];
    rows: Record<string, unknown>[]; col(name: string): ArrayLike<unknown>; cell(row: number, name: string): Cell;
  }
  /**
   * A named query's answer under the App's filters; the period before beside it, for a query that compares. While a
   * newer answer loads or after it failed, the last one is kept (stale), with why it failed and \`retry\` to ask again.
   */
  export type NamedResult = Result & {
    /** Which query it answers. */
    readonly query?: string;
    previous?: Result; asked: Record<string, string | string[]>; stale?: boolean; failed?: string; retry?: () => void;
  };
  export type Format = "money" | "money-compact" | "number" | "percent" | "date" | "text";
  export interface Derived { kind: "derived"; name: string; value: number | null; inputs: Traced[]; recipe: string }
  export interface Assumption { kind: "assumption"; name: string; label: string; value: number; unit: "share" | "money" | "count" | "days"; setBy: string }
  export type Traced = Cell | Derived | Assumption;
}
`;

/** What an App imports, as its code sees it (apps as code): the API the react-app-craft skill shows. */
export const APP_DTS = `/**
 * What an App imports (apps as code): its data (named queries, filters, the record shown, what-ifs), traced values,
 * and the primitives worth reusing. Everything else on its page is its own code.
 */
declare module "@opendash/app" {
  import type { JSX } from "react";
  import type { QueryId, FilterId, NamedResult, Result, Traced, Format, Derived, Assumption, Cell, Columns, RowNumber, Works } from "@opendash/app-runtime";
  export type { QueryId, FilterId, NamedResult, Traced, Format, Derived, Assumption, Cell, RowNumber };
  /**
   * A row of a query: a number column is a RowNumber; a text column is string | null; a date column is its ISO text or
   * null ("2026-09-01T00:00:00.000Z"); a yes/no column is the text "true" or "false". Its dataset's key is never null.
   */
  export type Row<Q extends QueryId> = Q extends keyof Columns ? Columns[Q] : Record<string, unknown>;
  /** A query's columns, by name. */
  export type ColumnOf<Q extends QueryId> = keyof Row<Q> & string;
  /** A query's answer, its rows and cells named by its own columns. */
  export type QueryResult<Q extends QueryId> = Omit<NamedResult, "rows" | "cell" | "col" | "previous" | "query"> & Named<Q> & {
    readonly query: Q;
    /** The period before, for a query that compares: the same columns. */
    previous?: Omit<Result, "rows" | "cell" | "col"> & Named<Q>;
  };
  interface Named<Q extends QueryId> {
    rows: Row<Q>[];
    cell(row: number, column: ColumnOf<Q>): Cell;
    col<C extends ColumnOf<Q>>(column: C): ArrayLike<Row<Q>[C]>;
  }
  export type Condition = [column: string, op: "=" | "in" | "contains" | ">=" | "<=" | "<" | "is null", value?: unknown];
  /**
   * A named query's answer under the App's filters: status loading, ok or error; rows; cell(row, column) a traced
   * value for Value. Paging, sort, conditions and a record only as its query declares them (the server holds it).
   */
  export function useQuery<Q extends QueryId>(
    id: Q,
    opts?: { page?: number; pageSize?: number; sort?: string; where?: Condition[]; search?: string; record?: string | number | null },
  ): QueryResult<Q>;
  /** A filter's value, and how to set it (kept in the page's address). */
  export function useFilter(id: FilterId): [string | string[] | undefined, (value: string | string[]) => void];
  /** The record shown (its key), and how to show another (kept in the page's address). */
  export function useRecord(): [string | number | null, (key: string | number | null) => void];
  /**
   * Work on the records of a query's answer, for pieces you draw yourself (a card, a row, a record's page): the query
   * declares "work" and has a key. const work = useWork(q), then work.of(row.id).owner, and a button's
   * onClick={() => work.set(row.id, { ownerId: work.me, status: "Taking it" })}. Only in the handler of something the
   * person pressed (or after an awaited set in it), never on a timer. Two queries on one dataset share the work, so a list and a record's page agree.
   */
  export function useWork<Q extends QueryId>(q: { readonly query: Q; status: string; rows: readonly object[] } & (Q extends keyof Works ? unknown : { 'this query declares no "work" in the manifest: add it, or pass the query that does': never })): {
    status: "loading" | "ok" | "error"; error: string | null;
    /** False for someone who only reads: show the work, not the buttons. */
    canWork: boolean;
    /** The person looking (an id in people), or null. */
    me: string | null;
    people: { id: string; name: string }[];
    /** The statuses the query declares, in order. */
    statuses: string[];
    of(key: Key): { ownerId: string | null; owner: string | null; status: string | null; followUp: string | null; note: string | null; updatedAt: string | null; updatedBy: string | null };
    saving(key: Key): boolean;
    /** Saves what's given (null clears it) and says whether it was kept; followUp is a day, "2026-11-20". */
    set(key: string | number, change: { ownerId?: string | null; status?: string | null; followUp?: string | null; note?: string | null }): Promise<boolean>;
    /** The query's "actions", and running one on a record: the person confirms it on OpenDash's own dialog. */
    actions: { id: string; label: string }[];
    act(key: string | number, action: string): void;
    /** Opens the analyst with this record, for a question about it. */
    ask(key: string | number): void;
  };
  type Key = string | number | RowNumber | null | undefined;
  export function useAssumption(name: string, initial: number, meta: { label: string; unit: Assumption["unit"]; setBy: string; min?: number; max?: number; step?: number }): Assumption;
  export function derive(name: string, inputs: Traced[], fn: (...v: number[]) => number, recipe?: string): Derived;
  export function format(v: unknown, f?: Format, signed?: boolean): string;
  /** A number from the data, drawn so a press opens where it came from. Draw every figure from a query with it. */
  export function Value(p: { of: Traced | null | undefined; format?: Format; signed?: boolean }): JSX.Element;
  export type ChartType = "line" | "bar" | "area" | "scatter" | "bullet" | "calendar" | "funnel" | "treemap" | "waterfall" | "heatmap" | "sankey" | "timeline" | "boxplot";
  /**
   * A query drawn as a chart: its tooltips, its numbers opening their rows, its loading and empty states. It sets its
   * own height (about 300px, more for many bars): leave it room, never a box of a fixed height around it.
   */
  export function Chart<Q extends QueryId>(p: {
    query: Q; type: ChartType; x?: ColumnOf<Q>; y: ColumnOf<Q>[]; id?: string; title?: string; format?: Format;
    horizontal?: boolean; stack?: boolean; series?: ColumnOf<Q>; facet?: ColumnOf<Q>; top?: number; target?: number | ColumnOf<Q>;
    label?: ColumnOf<Q>; stages?: string[]; cumulative?: boolean; scale?: "shared" | "own";
  }): JSX.Element;
  /** A query's rows as a data grid: sorting, paging, column filters, totals, work and actions as its query declares. */
  export function DataGrid<Q extends QueryId>(p: {
    query: Q;
    columns?: { column: ColumnOf<Q>; label?: string; format?: Format | "bar" | "badge" | "person" | "dots"; tones?: Record<string, "good" | "warn" | "bad" | "neutral"> }[];
    filterable?: boolean; pageSizes?: number[]; totals?: Record<string, "sum" | "avg" | "min" | "max" | "count">;
  }): JSX.Element;
  /** One of the App's summaries, written from its queries' answers. */
  export function Summary(p: { id: string }): JSX.Element;
  /**
   * Where a query's numbers come from, in a quiet line ("Warehouse · Accounts"). Chart and DataGrid say it under
   * themselves: put it under a piece you draw yourself from a query (a stat, a list of your own). Said once a page.
   */
  export function Source(p: { query: QueryId }): JSX.Element | null;
  /** A timing mark, reported to the page (for measurements). */
  export function mark(name: string): void;
  // The kit's controls: use these, never a hand-made <select>, tab strip, date input or search box.
  /** One of the App's filters as the kit draws it: a period's date range (presets, a calendar), a select's searchable picker. */
  export function Filter(p: { id: FilterId }): JSX.Element;
  /** The App's filters (or those named) in one compact row, each with its name inside it. */
  export function Filters(p: { ids?: FilterId[] }): JSX.Element;
  /** Views of the App as tabs under its header (a count beside a name when given). */
  export function Tabs(p: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange(id: string): void; label?: string }): JSX.Element;
  /** A small choice of two to five, side by side (Week / Month). */
  export function Segmented(p: { options: { value: string; label: string }[]; value: string; onChange(value: string): void; label: string }): JSX.Element;
  /** A choice of the App's own, searchable (an autocomplete when there are many), one or several. */
  export function Picker(p: { label: string; value: string[]; options: (string | { value: string; count?: number })[]; onChange(value: string[]): void; multiple?: boolean; searchable?: boolean; allLabel?: string }): JSX.Element;
  /** A select of the App's own, its name inside it. */
  export function Select(p: { label: string; value: string; options: (string | { value: string; label: string })[]; onChange(value: string): void }): JSX.Element;
  /** A search field of the App's own (feed it to a query's "contains" condition). */
  export function Search(p: { value: string; onChange(value: string): void; placeholder?: string }): JSX.Element;
}

`;

export const RUNTIME_DTS = SHARED_DTS + APP_DTS;
const union = (ids: string[]) => (ids.length ? ids.map((i) => JSON.stringify(i)).join(" | ") : "never");

/** A value's type in a row, by its column's kind; a column nothing describes stays unknown. */
const typeOf = (kind: ColumnKind | undefined, key: boolean) =>
  kind === undefined ? "unknown" : kind === "number" ? "RowNumber" : key ? "string" : "string | null";

/**
 * The App's ids: its queries and filters, and each query's row, typed by what its dataset's columns hold (`catalogs`,
 * with the App's own datasets beside them).
 */
export function idsDts(d: Definition, catalogs: Record<string, Catalog> = {}): string {
  const all = withOwnDatasets(catalogs, d.datasets);
  const row = (q: Definition["queries"][string]) => {
    const sets = all[q.source.connection];
    const ds = sets && Object.hasOwn(sets, q.source.dataset) ? sets[q.source.dataset] : undefined;
    const kinds = outputKindsOf(q, ds);
    // Only the dataset's own key is never empty: a query may name any column of its as its key.
    const key = q.select ? ds?.key : undefined;
    return outputsOf(q)
      .map((name) => `${JSON.stringify(name)}: ${typeOf(kinds[name], name === key)}`)
      .join("; ");
  };
  return [
    'import "@opendash/app-runtime";',
    'declare module "@opendash/app-runtime" {',
    "  interface Ids {",
    `    queries: ${union(Object.keys(d.queries))};`,
    `    filters: ${union(Object.keys(d.filters))};`,
    "  }",
    "  interface Columns {",
    ...Object.entries(d.queries).map(([id, q]) => `    ${JSON.stringify(id)}: { ${row(q)} };`),
    "  }",
    // The queries whose records a team can work on: useWork takes only these.
    "  interface Works {",
    ...Object.entries(d.queries).flatMap(([id, q]) => (q.work ? [`    ${JSON.stringify(id)}: true;`] : [])),
    "  }",
    "}",
    "",
  ].join("\n");
}

/** What a free page's script works with, as the page-craft skill shows it. page.eval.ts holds it to the frame's own. */
export const PAGE_DTS = `/** There already, on every page: nothing to import. */
declare const opendash: {
  /**
   * A named query's answer. \`tell\` is called with it at once (status "loading"), when it's in, and each time it
   * changes: a filter moved, another page asked for, the team's work saved. \`ask\` is what the query declares.
   */
  query(id: string, tell: (q: Answer) => void, ask?: Ask): { ask(next: Ask): void; stop(): void };
  /** One of the manifest's filters: every query it narrows answers again. */
  filter(id: string): { readonly value: string | string[] | undefined; set(value: string | string[]): void };
  /** The key of the record shown, kept in the page's address so a link opens it. Set it, or null for none. */
  record: string | number | null;
  /** Called when a filter or the record shown changes (the browser's Back too). */
  onChange(fn: () => void): () => void;
  /** Markup from a template: \`el.innerHTML = opendash.html\\\`<li>\\\${row.name}</li>\\\`\`. A value in it is always text; arrays and other html\`\` go in as markup; null and false draw nothing. */
  html(parts: TemplateStringsArray, ...values: unknown[]): Markup;
  /** A value as text: 1234 → "1,234", money → "$1,234", percent takes a fraction, date → "Oct 7, 2026". */
  format(value: unknown, as?: Format): string;
  /** A chart of your own on an element of the page, from any ECharts option (option.series, xAxis, …). Again to change it.
   *  \`opens\` says which figure a pressed point is: \`(p) => q.opens(p.index, "paid")\`, p.series when it has several. */
  chart(on: HTMLElement, option: object, opens?: (p: { series: number; index: number; name: string }) => Markup | null | undefined): unknown;
  /** One of OpenDash's finished pieces on an element, which is the piece's from then on (never write into it):
   *  DataGrid { query }, Chart { query, type, x, y }, Filters {}, Filter { id }, Summary { id }, Source { query }. */
  draw(on: Element, piece: "DataGrid" | "Chart" | "Filters" | "Filter" | "Summary" | "Source", props?: object): { remove(): void };
};
type Format = "number" | "money" | "money-compact" | "percent" | "date" | "text";
/** \`where\` narrows a query whose rows declare "conditions", by its own columns: [["month", "=", "2026-05"], ["plan", "in", ["Pro", "Team"]]]; [] for none. */
interface Ask { page?: number; pageSize?: number; sort?: string; search?: string; where?: [column: string, op: "=" | "in" | "contains" | ">=" | "<=" | "<" | "is null", value?: unknown][]; record?: string | number }
interface Answer {
  status: "loading" | "ok" | "error"; error?: string; retry?(): void;
  /** Its rows, by the query's own columns: numbers are numbers, a date is ISO text, a yes/no is true or false. */
  rows: Record<string, any>[];
  /** Every row there is, when this is one page of them. */
  total: number;
  /** A newer answer is loading and this is the last one. When that failed, why. */
  stale?: boolean; failed?: string;
  /** The period before, for a query that compares. */
  previous?: { rows: Record<string, any>[] };
  /** The record it's the answer for, for a query declared with "record". */
  record?: string;
  /** A figure as markup: pressing it opens the rows behind it. For a query of measures, every figure it gives.
   *  \`row\` is the row itself (sorted and filtered as you like), or its place in \`rows\`. */
  show(row: number | object, column: string, as?: Format): Markup;
  /** The same for what you draw: goes into the tag of a bar, a dot, a slice, a cell. \`<rect \${q.opens(r, "paid", "money")} data-hint="…" …>\` */
  opens(row: number | object, column: string, as?: Format): Markup;
  /** The team's work on its rows, for a query that declares "work". Kept in OpenDash, the same for everyone. */
  work?: {
    status: "loading" | "ok" | "error"; error: string | null;
    /** Whether this person may change it, their id, the people a record can go to, the statuses declared. */
    canWork: boolean; me: string | null; people: { id: string; name: string }[]; statuses: string[];
    of(key: string | number): { ownerId: string | null; owner: string | null; status: string | null; followUp: string | null; note: string | null };
    /** Saves a change, only from something the person pressed or typed. True once it's kept. OpenDash says it was saved, with Undo, or why it wasn't, with Try again; \`name\` is what it's about, for those words (the customer's name). */
    set(key: string | number, change: { ownerId?: string | null; status?: string | null; followUp?: string | null; note?: string | null }, name?: string): Promise<boolean>;
    saving(key: string | number): boolean;
    /** The query's declared actions, and one asked for: the person confirms it on OpenDash's own dialog. */
    actions: { id: string; label: string }[]; act(key: string | number, action: string): void;
  };
}
`;
