// The groups an App added up into one number: as the conditions that find their rows, and in words.
import { type Condition, GROUPS_CAP, type Grain } from "../protocol";
import { groupsOf } from "./contracts";
import type { NamedQuery } from "./definition";

export type GroupValue = string | number | null;
/** A number's group: the value of each column its query groups by. */
export type Group = Record<string, GroupValue>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A group's start, as the source gave it: a day, or a time. Invalid when it's neither. */
export const startOf = (value: GroupValue) =>
  new Date(typeof value === "string" && DAY.test(value) ? `${value}T00:00:00Z` : (value ?? Number.NaN));

/** The start of the next day, week, month, quarter or year after a group's start (as the warehouse truncates, UTC). */
export function nextGrain(start: Date, grain: Grain): Date {
  const t = new Date(start);
  if (grain === "day") t.setUTCDate(t.getUTCDate() + 1);
  else if (grain === "week") t.setUTCDate(t.getUTCDate() + 7);
  else if (grain === "month") t.setUTCMonth(t.getUTCMonth() + 1);
  else if (grain === "quarter") t.setUTCMonth(t.getUTCMonth() + 3);
  else t.setUTCFullYear(t.getUTCFullYear() + 1);
  return t;
}

/** Groups' starts as stretches with no gap in them, in order: each from its first start to its last. */
export function stretches(values: GroupValue[], grain: Grain): { first: Date; last: Date }[] {
  const out: { first: Date; last: Date }[] = [];
  for (const start of values.map(startOf).sort((a, b) => a.getTime() - b.getTime())) {
    const run = out.at(-1);
    if (run && start.getTime() <= nextGrain(run.last, grain).getTime()) run.last = start;
    else out.push({ first: start, last: start });
  }
  return out;
}

/**
 * What the groups differ in: each column's values, and whether the groups are every combination of them. Open and
 * pending for each priority are; urgent ones that are open and low ones that are pending aren't.
 */
export function spread(q: NamedQuery, groups: Group[]): { values: Map<string, GroupValue[]>; whole: boolean } {
  return spreadOver(
    groupsOf(q).filter((k) => groups.some((g) => k in g)),
    groups,
  );
}
const tuple = (keys: string[], g: Group) => JSON.stringify(keys.map((k) => g[k] ?? null));
function spreadOver(keys: string[], groups: Group[]) {
  const values = new Map(keys.map((k) => [k, [...new Set(groups.map((g) => g[k] ?? null))]]));
  const different = new Set(groups.map((g) => tuple(keys, g))).size;
  return { values, whole: different === [...values.values()].reduce((n, v) => n * v.length, 1) };
}

/** Values in one list, at most (a statement's limit). */
const LIST = 200;
/** Conditions that say which groups, at most: past it they're too many separate ones to ask a warehouse about at once. */
const CONDITIONS = 200;

const all = (parts: Condition[]): Condition => {
  const flat = parts.flatMap((p) => (!Array.isArray(p) && "all" in p ? p.all : [p]));
  return flat.length === 1 ? (flat[0] as Condition) : { all: flat };
};
const any = (parts: Condition[]): Condition => (parts.length === 1 ? (parts[0] as Condition) : { any: parts });
const count = (c: Condition): number =>
  Array.isArray(c) ? 1 : ("all" in c ? c.all : c.any).reduce((n, x) => n + count(x), 0);

/**
 * The rows of these groups and no others, in few conditions: twelve months in a row are two of them, and groups that
 * aren't every combination are split by the column with the fewest values, those that go with the same others together.
 * Null when there are too many separate ones to ask for.
 */
export function rowsOf(q: NamedQuery, groups: Group[], isTime: (column: string) => boolean): Condition | null {
  if (!groups.length || groups.length > GROUPS_CAP) return null;
  const columns = new Map(
    (q.by ?? []).map((b, i) => [groupsOf(q)[i] as string, b.split(":") as [string, Grain | undefined]]),
  );
  const holds = (key: string, values: GroupValue[]): Condition => {
    const [column, grain] = columns.get(key) as [string, Grain | undefined];
    const some = values.filter((v) => v !== null);
    const lists = Array.from({ length: Math.ceil(some.length / LIST) }, (_, i) => some.slice(i * LIST, (i + 1) * LIST));
    const parts: Condition[] = grain
      ? stretches(some, grain).map(({ first, last }) => ({
          all: [
            [column, ">=", first.toISOString()],
            [column, "<", nextGrain(last, grain).toISOString()],
          ],
        }))
      : // A list of times has nothing to bind it with.
        some.length === 1 || isTime(column)
        ? some.map((v): Condition => [column, "=", v])
        : lists.map((v): Condition => [column, "in", v]);
    return any([...parts, ...(values.includes(null) ? [[column, "is null"] as Condition] : [])]);
  };
  const found = (keys: string[], of: Group[]): Condition => {
    const { values, whole } = spreadOver(keys, of);
    if (whole) return all(keys.map((k) => holds(k, values.get(k) as GroupValue[])));
    const [by] = [...keys].sort((a, b) => (values.get(a)?.length ?? 0) - (values.get(b)?.length ?? 0)) as [string];
    const rest = keys.filter((k) => k !== by);
    const alike = new Map<string, { values: GroupValue[]; groups: Group[] }>();
    for (const value of values.get(by) as GroupValue[]) {
      const its = of.filter((g) => (g[by] ?? null) === value);
      const same = [...new Set(its.map((g) => tuple(rest, g)))].sort().join();
      const had = alike.get(same);
      if (had) had.values.push(value);
      else alike.set(same, { values: [value], groups: its });
    }
    return any([...alike.values()].map((a) => all([holds(by, a.values), found(rest, a.groups)])));
  };
  const keys = groupsOf(q);
  const made = keys.length ? found(keys, groups) : { all: [] };
  return count(made) > CONDITIONS ? null : made;
}
