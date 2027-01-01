/**
 * A free page: an App written as HTML, CSS and a script, in any layout and look. Its markup goes into the frame's body
 * (through the lockdown's cleaner) and its script runs once it's there, with one object to work with: `opendash`. That
 * gives it what the page can't have by itself: its named queries' answers, its filters, the team's work, a figure that
 * opens the rows behind it, and the kit's pieces where it wants one. The queries, their checks, the drafts and the
 * versions are the same as any App's.
 */
import {
  type ComponentType,
  createElement,
  type JSX,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { unpressed } from "./bridge";
import {
  AppFilter,
  AppFilters,
  Chart,
  DataGrid,
  registerApp,
  Source,
  Summary,
  useOpenFigure,
  useQuery,
  useStore,
  useWork,
} from "./dashboard";
import { saveAndSay, sayUnanswered } from "./finish/saved";
import { chartOn } from "./kit";
import { type Format, format } from "./values";

interface FreePage {
  html: string;
  css: string;
  body: { className: string; style: string };
}

type Ask = NonNullable<Parameters<typeof useQuery>[1]>;
type NamedResult = ReturnType<typeof useQuery>;
/** The team's work as a page has it: what it saves, or couldn't, the frame says (`saveAndSay`), so `error` is only ever why it didn't load. */
type Work = Omit<ReturnType<typeof useWork>, "set" | "fresh"> & {
  set(key: string | number, change: Parameters<ReturnType<typeof useWork>["set"]>[1], name?: string): Promise<boolean>;
};
/** An answer as a page's script gets it. */
export type Answer = NamedResult & {
  /** A figure of the answer as markup: pressing it opens the rows behind it. */
  show(row: number, column: string, as?: Format): Markup;
  /** The team's work on its records, when the query declares it. */
  work?: Work;
};

// ---- markup: what a page writes into itself, a value in it always text ---------------------------------------------

class Markup {
  constructor(private readonly text: string) {}
  toString() {
    return this.text;
  }
}
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escaped = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ENTITIES[c] as string);
const written = (v: unknown): string => {
  if (v === null || v === undefined || typeof v === "boolean") return "";
  if (Array.isArray(v)) return v.map(written).join("");
  return v instanceof Markup ? v.toString() : escaped(v);
};
const html = (parts: TemplateStringsArray, ...values: unknown[]): Markup =>
  new Markup(parts.map((part, i) => part + (i < values.length ? written(values[i]) : "")).join(""));

// ---- what the page asked for ------------------------------------------------------------------------------------------

interface Watching {
  id: number;
  query: string;
  ask: Ask;
  tell(answer: Answer): void;
  answer: Answer | null;
}
interface Placed {
  id: number;
  on: Element;
  piece: ComponentType<Record<string, unknown>>;
  props: Record<string, unknown>;
}
const PIECES: Record<string, ComponentType<never>> = {
  Chart,
  DataGrid,
  Filters: AppFilters,
  Filter: AppFilter,
  Summary,
  Source,
};

let nextId = 1;
const watching = new Map<number, Watching>();
const placed = new Map<number, Placed>();
const listeners = new Set<() => void>();
let changed = () => {};
let store: ReturnType<typeof useStore> | null = null;
const open = () => {
  if (!store) throw new Error("opendash is ready once the page is drawn: use it in the page's script.");
  return store;
};

const opendash = {
  /**
   * A named query's answer, under the filters as they are: `tell` hears it at once (loading first) and each time it
   * changes. `ask` is what its query declares: page, pageSize, sort, where, search, record.
   */
  query(query: string, tell: (answer: Answer) => void, ask: Ask = {}) {
    if (!Object.hasOwn(open().definition.queries, query)) throw new Error(`There's no query ${query} in the manifest.`);
    if (typeof tell !== "function") throw new Error(`opendash.query("${query}", (answer) => { … }) takes a function.`);
    const id = nextId++;
    watching.set(id, { id, query, ask, tell, answer: null });
    changed();
    return {
      /** Asks again with something else: another page, a search, a record. */
      ask(next: Ask) {
        const w = watching.get(id);
        if (w) watching.set(id, { ...w, ask: { ...w.ask, ...next } });
        changed();
      },
      stop() {
        watching.delete(id);
        changed();
      },
    };
  },
  /** A filter's value and how to set it: every query it narrows answers again. */
  filter(id: string) {
    if (!Object.hasOwn(open().definition.filters, id)) throw new Error(`There's no filter ${id} in the manifest.`);
    return {
      get value() {
        return open().filters[id];
      },
      set: (value: string | string[]) => open().setFilter(id, value),
    };
  },
  /** The record shown (its key), kept in the page's address so a link opens it. */
  get record() {
    return open().record;
  },
  set record(key: string | number | null) {
    open().setRecord(key);
  },
  /** Called when a filter or the record shown changes. */
  onChange(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  html,
  format,
  /** One of the kit's pieces on an element of the page: Chart, DataGrid, Filters, Filter, Summary, Source. */
  draw(on: Element, name: string, props: Record<string, unknown> = {}) {
    const piece = Object.hasOwn(PIECES, name) ? PIECES[name] : undefined;
    if (!piece) throw new Error(`opendash.draw takes ${Object.keys(PIECES).join(", ")}, not ${name}.`);
    if (!(on instanceof Element)) throw new Error(`opendash.draw(element, "${name}") needs an element of the page.`);
    const had = [...placed.values()].find((p) => p.on === on);
    const id = had?.id ?? nextId++;
    if (!had) on.textContent = "";
    placed.set(id, { id, on, piece: piece as unknown as Placed["piece"], props });
    changed();
    return {
      remove() {
        placed.delete(id);
        changed();
      },
    };
  },
  /** A chart of the page's own, from any ECharts option. Call it again on the same element to change it. */
  chart: (on: HTMLElement, option: object) => chartOn(on, option),
};

const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/**
 * Its rows with a yes/no column's values as true and false. The wire carries them as text, and to a script "false" is
 * true: a page once told every flat-price customer they paid by the seat. An App's own dataset says which columns are
 * yes/no; in a released one, a column that holds nothing else.
 */
function rowsOf(result: NamedResult, declared: Map<string, string> | null): Record<string, unknown>[] {
  const yesNo = result.columns
    .filter((c) => c.kind === "text")
    .map((c) => c.name)
    .filter((name) => {
      if (declared) return declared.get(name) === "boolean";
      const said = result.rows.map((r) => r[name]).filter((v) => v !== null && v !== undefined);
      return said.length > 0 && said.every((v) => v === "true" || v === "false");
    });
  if (!yesNo.length) return result.rows;
  return result.rows.map((r) => ({
    ...r,
    ...Object.fromEntries(yesNo.map((name) => [name, r[name] === null ? null : r[name] === "true"])),
  }));
}

/** One query a page watches: its answer told when it changes, and only then. */
function Watch({ w }: { w: Watching }): null {
  const result = useQuery(w.query, w.ask);
  const work = useWork(result);
  const { definition, report } = useStore();
  const opens = useOpenFigure(w.query);
  // The work as it is now, for an Undo pressed some answers later.
  const workNow = useRef(work);
  workNow.current = work;
  useEffect(() => sayUnanswered(w.query, w.id, result.failed, result.retry), [w, result.failed, result.retry]);
  useEffect(() => () => sayUnanswered(w.query, w.id), [w]);
  const declares = Boolean(definition.queries[w.query]?.work);
  const own = definition.datasets?.[definition.queries[w.query]?.source.dataset ?? ""];
  // The same rows for the same answer: a page told again because someone took one still finds its own.
  const rows = useMemo(
    () => rowsOf(result, own ? new Map(own.columns.map((c) => [c.name, c.type])) : null),
    [result, own],
  );
  const key = result.key;
  const atWork = declares
    ? JSON.stringify([
        work.status,
        work.error,
        work.canWork,
        work.me,
        key ? result.rows.map((r) => [work.of(r[key] as string), work.saving(r[key] as string)]) : [],
      ])
    : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: told for a new answer or new work, never for a redraw
  useLayoutEffect(() => {
    // Asked anew of the server for an Undo; a page has the record as it was told it.
    const { fresh: _, ...told } = work;
    const answer: Answer = {
      ...result,
      rows,
      show: (row, column, as = "number") => {
        const cell = result.cell(row, column);
        const text = escaped(format(cell.value, as));
        return new Markup(
          opens(cell)
            ? `<span class="od-value" data-od-value="" data-od-figure="${w.id}:${row}:${escaped(column)}" role="button" tabindex="0" title="Open the rows behind this number">${text}</span>`
            : `<span class="od-value" data-od-value="">${text}</span>`,
        );
      },
      ...(declares
        ? {
            work: {
              ...told,
              error: work.status === "error" ? work.error : null,
              set: (key, change, name) => saveAndSay(() => workNow.current, w.query, key, change, name),
            },
          }
        : {}),
    };
    w.answer = answer;
    figures.set(w.id, (row, column) => opens(result.cell(row, column))?.());
    try {
      unpressed(() => w.tell(answer));
    } catch (e) {
      console.error(e);
      report("app", "error", `drawing ${w.query}: ${said(e)}`);
    }
    return () => {
      figures.delete(w.id);
    };
  }, [
    w.tell,
    result.status === "ok" ? result : null,
    result.status,
    result.stale,
    result.failed,
    result.error,
    result.record,
    atWork,
  ]);
  return null;
}
const figures = new Map<number, (row: number, column: string) => void>();
const pressedFigure = (target: EventTarget | null): boolean => {
  const at = target instanceof Element ? target.closest<HTMLElement>("[data-od-figure]") : null;
  const [id, row, ...column] = (at?.dataset.odFigure ?? "").split(":");
  const go = figures.get(Number(id));
  if (!at || !go) return false;
  go(Number(row), column.join(":"));
  return true;
};

/** A page's script written for a whole document waits for it to be ready: here it is, by the time the script runs. */
function readyAlready() {
  for (const on of [document, window]) {
    const add = on.addEventListener.bind(on) as typeof on.addEventListener;
    on.addEventListener = ((
      type: string,
      fn: EventListenerOrEventListenerObject,
      options?: AddEventListenerOptions,
    ) => {
      if (type !== "DOMContentLoaded" && type !== "load") return add(type, fn, options);
      const event = new Event(type);
      queueMicrotask(() => (typeof fn === "function" ? fn.call(on, event) : fn?.handleEvent(event)));
    }) as typeof on.addEventListener;
  }
}

function Page({ page, run }: { page: FreePage; run: () => void }): JSX.Element {
  const now = useStore();
  store = now;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const at = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page is written once, then it's its own script's
  useLayoutEffect(() => {
    const box = at.current as HTMLDivElement;
    // Its own body: the frame's, with nothing of ours between it and what it holds.
    const root = document.getElementById("root") as HTMLElement;
    root.style.display = "contents";
    document.body.className = page.body.className;
    document.body.setAttribute("style", page.body.style);
    changed = redraw;
    box.innerHTML = page.html;
    try {
      run();
    } catch (e) {
      console.error(e);
      now.report("app", "error", `its script stopped: ${said(e)}`);
      const note = document.createElement("p");
      note.className = "od-error";
      note.textContent = `This App's script stopped: ${said(e)}`;
      box.prepend(note);
    }
    return () => {
      changed = () => {};
      watching.clear();
      placed.clear();
      listeners.clear();
      root.style.display = "";
      document.body.removeAttribute("class");
      document.body.removeAttribute("style");
    };
  }, []);
  useEffect(() => {
    const press = (e: MouseEvent) => {
      if (pressedFigure(e.target)) e.stopPropagation();
    };
    const key = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && pressedFigure(e.target)) e.preventDefault();
    };
    window.addEventListener("click", press, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("click", press, true);
      window.removeEventListener("keydown", key, true);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: heard when these change
  useEffect(() => {
    for (const fn of listeners) fn();
  }, [now.filters, now.record]);
  // A piece whose element the page has since replaced goes with it.
  const there = [...placed.values()].filter((p) => p.on.isConnected);
  return (
    <>
      <div ref={at} style={{ display: "contents" }} />
      {[...watching.values()].map((w) => (
        <Watch key={w.id} w={w} />
      ))}
      {there.map((p) => createPortal(createElement(p.piece, p.props), p.on, String(p.id)))}
    </>
  );
}

/** A free page's bundle calls this as it loads: its markup and styles, and what runs its scripts. */
export function registerPage(page: FreePage, run: () => void) {
  readyAlready();
  Object.defineProperty(window, "opendash", { value: Object.freeze(opendash), configurable: false, writable: false });
  registerApp(() => <Page page={page} run={run} />, page.css);
}
