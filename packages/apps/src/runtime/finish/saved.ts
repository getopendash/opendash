/**
 * A change to the team's work from a page, and what's said of it: in words, with Undo, or why it wasn't kept, with Try
 * again. What one press changed is said as one, and undone as one.
 */
import { pressNumber } from "../bridge";
import { say, unsay } from "./notice";

type Change = { ownerId?: string | null; status?: string | null; followUp?: string | null; note?: string | null };
type Field = keyof Change;
type Kept = { [K in Field]: string | null };
interface Work {
  me: string | null;
  people: { id: string; name: string }[];
  of(key: string | number): Kept;
  /** The record as the server has it now. */
  fresh(key: string | number): Promise<Kept>;
  set(key: string | number, change: Change, failed?: (why: string) => void): Promise<boolean>;
}

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso.slice(0, 10)}T00:00:00Z`),
  );
/** What changed, as a colleague would say it. */
function inWords(change: Change, work: Work): string {
  const out: string[] = [];
  if ("ownerId" in change)
    out.push(
      !change.ownerId
        ? "nobody has it now"
        : change.ownerId === work.me
          ? "it's yours"
          : `given to ${work.people.find((p) => p.id === change.ownerId)?.name ?? "someone else"}`,
    );
  if ("status" in change && (change.status || !out.length))
    out.push(change.status ? `marked “${change.status}”` : "its status is cleared");
  if ("followUp" in change) out.push(change.followUp ? `follow-up on ${day(change.followUp)}` : "no follow-up now");
  if ("note" in change) out.push(change.note ? "note saved" : "note removed");
  return out.join(", ");
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A browser's own words for a lost connection say nothing to a person. */
const reason = (why: string) =>
  /failed to fetch|networkerror|load failed|network request failed/i.test(why) ? "OpenDash couldn't be reached." : why;
/** A value as the server keeps it: a note without the space around it, and nothing for an empty one. */
const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a?.trim() || null) === (b?.trim() || null);
const only = (of: Change, fields: Field[]) => Object.fromEntries(fields.map((f) => [f, of[f] ?? null])) as Change;

/** Puts one change back: false when someone has changed it since, and theirs stayed. */
type Step = () => Promise<boolean>;
let last: { press: number; back: Step[] } = { press: -1, back: [] };
/** Changes on their way, by record: what a second one to the same record follows. */
const sent = new Map<string, Change>();
/** What couldn't be saved and is still said, by its notice: put right by any later save of the same. */
const failed = new Map<string, { at: string; fields: Field[] }>();
let problems = 0;
let tries = 0;
/** How many changes the page has asked for so far: a button that saves did something, even where it may not. */
export const triedToSave = () => tries;

/** The newest first, as they were made, one after the other. */
async function undo(steps: Step[]) {
  const mine = { press: -1, back: [] };
  last = mine;
  let others = 0;
  for (const [i, step] of steps.entries())
    try {
      if (!(await step())) others += 1;
    } catch (e) {
      return say({
        id: "undo",
        problem: true,
        words: i ? `${i} of ${steps.length} undone` : "That wasn't undone",
        why: reason(e instanceof Error ? e.message : ""),
        act: { label: "Try again", run: () => void undo(steps.slice(i)) },
      });
    }
  if (others)
    say({
      id: "undo",
      problem: true,
      words: steps.length > 1 ? `${steps.length - others} of ${steps.length} undone` : "That wasn't undone",
      why: "Someone has changed it since, and theirs stays.",
    });
  // Something saved meanwhile has the say.
  else if (last === mine) say({ id: "kept", words: "Undone" });
}

/** Saves it and says so. `name` is what the change is about, in the page's words: a customer, a ticket. */
export async function saveAndSay(
  now: () => Work,
  query: string,
  key: string | number,
  change: Change,
  name?: string,
): Promise<boolean> {
  tries += 1;
  const press = pressNumber();
  const at = `${query} ${key}`;
  const was: Change = { ...now().of(key), ...sent.get(at) };
  const fields = (Object.keys(change) as Field[]).filter((f) => !same(change[f], was[f]));
  let why = "";
  const on = { ...sent.get(at), ...change };
  sent.set(at, on);
  const ok = await now().set(key, change, (w) => {
    why = w;
  });
  if (sent.get(at) === on) sent.delete(at);
  const about = name?.trim() ? `${name.trim()}: ` : "";
  if (!ok) {
    const id = `save:${problems++}`;
    failed.set(id, { at, fields: Object.keys(change) as Field[] });
    say({
      id,
      problem: true,
      words: about ? `${about}not saved` : "That wasn't saved",
      why: reason(why),
      act: { label: "Try again", run: () => void saveAndSay(now, query, key, change, name) },
    });
    return false;
  }
  // An older try at the same must not be there to be pressed over this one.
  for (const [id, f] of failed)
    if (f.at === at && f.fields.every((x) => x in change)) {
      failed.delete(id);
      unsay(id);
    }
  if (!fields.length) return true;
  const before = only(was, fields);
  const back: Step = async () => {
    const is = await now().fresh(key);
    const mine = fields.filter((f) => same(is[f], change[f]));
    if (mine.length) {
      let not = "";
      if (!(await now().set(key, only(before, mine), (w) => (not = w)))) throw new Error(not);
    }
    return mine.length === fields.length;
  };
  last = { press, back: last.press === press ? [back, ...last.back] : [back] };
  const steps = last.back;
  const done = inWords(only(change, fields), now());
  say({
    id: "kept",
    words: steps.length > 1 ? `${steps.length} changes saved` : about ? about + done : capital(done),
    act: { label: "Undo", run: () => void undo(steps) },
  });
  return true;
}

/** Who asked and wasn't answered, by query: two parts of a page may watch the same one. */
const unanswered = new Map<string, Set<number>>();
/** A question the page asked that came back with no answer while the last one still stands: said, until it's answered. */
export function sayUnanswered(query: string, watcher: number, why?: string, retry?: () => void) {
  const id = `query:${query}`;
  const waiting = unanswered.get(query) ?? new Set();
  unanswered.set(query, waiting);
  if (!why) {
    if (waiting.delete(watcher) && !waiting.size) unsay(id);
    return;
  }
  waiting.add(watcher);
  say({
    id,
    problem: true,
    words: "Part of this page didn't change",
    why: `It still shows what it did before. ${reason(why)}`,
    ...(retry ? { act: { label: "Try again", run: retry } } : {}),
  });
}
