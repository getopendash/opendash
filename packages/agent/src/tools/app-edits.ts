/**
 * Small changes to an App's files, each its exact old text and the new. One that doesn't fit never costs the others:
 * those that do are made, and each that doesn't is said with the lines that look most like it, so the next call sends
 * only that one again.
 */
export interface Edit {
  file: string;
  old: string;
  new: string;
}

/** The most of a file shown for an edit that didn't fit. */
const SHOWN_LINES = 14;
const SHOWN_CHARS = 1_200;

const words = (line: string) => new Set(line.match(/[\p{L}\p{N}_$]+/gu) ?? []);

/** How alike two lines are: 1 the same but for the spaces around them, 0 nothing shared. */
function alike(a: string, b: Set<string>, bTrimmed: string): number {
  if (a.trim() === bTrimmed) return 1;
  const w = words(a);
  if (!w.size || !b.size) return 0;
  let both = 0;
  for (const x of w) if (b.has(x)) both += 1;
  return (0.9 * 2 * both) / (w.size + b.size);
}

const shown = (lines: string[], from: number, count: number) => {
  const end = Math.min(lines.length, from + Math.min(count, SHOWN_LINES));
  return `lines ${from + 1}–${end} are:\n${lines.slice(from, end).join("\n").slice(0, SHOWN_CHARS)}`;
};

/** The lines of a file most like the old text an edit gave, or nothing when none are. */
function closest(lines: string[], old: string): string | null {
  const wanted = old.split("\n").filter((l) => l.trim());
  if (!wanted.length) return null;
  // Its first lines say where it is: a long one isn't compared whole at every place.
  const lead = wanted.slice(0, 8).map((l) => ({ trimmed: l.trim(), words: words(l) }));
  let best = { at: -1, score: 0 };
  for (let i = 0; i < lines.length; i += 1) {
    let score = 0;
    for (let j = 0; j < lead.length; j += 1) {
      const line = lines[i + j];
      const want = lead[j];
      if (line !== undefined && want) score += alike(line, want.words, want.trimmed);
    }
    if (score > best.score) best = { at: i, score };
  }
  return best.score / lead.length >= 0.35 ? shown(lines, best.at, wanted.length + 2) : null;
}

/** The places a run of whole lines stands in a file, read without the spaces around each line. */
function linesAt(lines: string[], old: string[]): number[] {
  const wanted = old.map((l) => l.trim());
  const at: number[] = [];
  for (let i = 0; i + wanted.length <= lines.length; i += 1) {
    if (wanted.every((w, j) => lines[i + j]?.trim() === w)) at.push(i);
  }
  return at;
}

/** The new lines at the depth the file has them, when the old text was given at another. */
function reindented(text: string[], given: string, actual: string): string[] {
  if (given === actual) return text;
  if (actual.startsWith(given)) {
    const more = actual.slice(given.length);
    return text.map((l) => (l.trim() ? more + l : l));
  }
  if (given.startsWith(actual)) {
    const less = given.slice(actual.length);
    return text.map((l) => (l.startsWith(less) ? l.slice(less.length) : l));
  }
  return text;
}
const indentOf = (line: string) => /^\s*/.exec(line)?.[0] ?? "";

/** One edit on a file's text: the text with it made, or why it can't be. */
export function editText(text: string, edit: Edit): { text: string } | { problem: string } {
  const at = text.indexOf(edit.old);
  if (at >= 0 && text.indexOf(edit.old, at + 1) < 0) {
    // Sent again after it was made: its old text is still there, as a part of the new ("<Header />" now followed by
    // "<Summary />"). Made twice, the addition would be there twice.
    const within = edit.old ? edit.new.indexOf(edit.old) : -1;
    if (within >= 0 && text.startsWith(edit.new, at - within) && at >= within) return { text };
    return { text: text.slice(0, at) + edit.new + text.slice(at + edit.old.length) };
  }
  if (at >= 0) {
    const on: number[] = [];
    for (let i = at; i >= 0 && on.length < 6; i = text.indexOf(edit.old, i + 1)) {
      on.push(text.slice(0, i).split("\n").length);
    }
    return {
      problem: `that old text is there more than once (lines ${on.join(", ")}): give more of the lines around it.`,
    };
  }
  // The same lines at another depth: one place only, and never guessed between two.
  const lines = text.split("\n");
  const old = edit.old.split("\n");
  while (old.length && !old[0]?.trim()) old.shift();
  while (old.length && !old.at(-1)?.trim()) old.pop();
  const places = old.length ? linesAt(lines, old) : [];
  if (places.length === 1) {
    const from = places[0] as number;
    const fresh = edit.new.split("\n");
    if (edit.new === "") fresh.length = 0;
    const next = reindented(fresh, indentOf(old[0] as string), indentOf(lines[from] as string));
    return { text: [...lines.slice(0, from), ...next, ...lines.slice(from + old.length)].join("\n") };
  }
  if (places.length > 1) {
    return {
      problem: `those lines are there more than once (from lines ${places
        .slice(0, 6)
        .map((p) => p + 1)
        .join(", ")}): give more of the lines around them.`,
    };
  }
  // Perhaps sent again after it was made; perhaps the new text is only somewhere else too. Said, never guessed: taken
  // as made, a change that wasn't would be lost without a word.
  const there = edit.new.trim().length >= 8 ? text.indexOf(edit.new) : -1;
  if (there >= 0) {
    return {
      problem: `that old text isn't in it, and the new text already is (line ${text.slice(0, there).split("\n").length}): if this change was made before, leave it out.`,
    };
  }
  const near = closest(lines, edit.old);
  return {
    problem: near ? `that old text isn't in it. Closest, ${near}` : "that old text isn't in it, nor anything like it.",
  };
}

/** Each edit made in turn on the files, and what stopped any that couldn't be. */
export function applyEdits(
  files: Record<string, string>,
  edits: Edit[],
): { files: Record<string, string>; made: number; problems: string[] } {
  const out = { ...files };
  const problems: string[] = [];
  let made = 0;
  edits.forEach((e, i) => {
    const which = `edit ${i + 1} (${e.file}):`;
    const text = Object.hasOwn(out, e.file) ? out[e.file] : undefined;
    if (text === undefined) {
      problems.push(`${which} there's no such file: write it whole with files.`);
      return;
    }
    const done = editText(text, e);
    if ("problem" in done) problems.push(`${which} ${done.problem}`);
    else {
      out[e.file] = done.text;
      made += 1;
    }
  });
  return { files: out, made, problems };
}
