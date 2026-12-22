// Small changes to an App's files: what fits is made, what doesn't costs only itself and is said with the lines most
// like it, and nothing is guessed between two places.
import { describe, expect, it } from "vitest";
import { applyEdits, editText } from "../src/tools/app-edits";

const QUEUE = `export function Queue() {
  const q = useQuery("q_open");
  return (
    <ul className="grid gap-2">
      {q.rows.map((r) => (
        <li key={r.id}>{r.name}</li>
      ))}
    </ul>
  );
}
`;
const edit = (old: string, next: string) => ({ file: "/Queue.tsx", old, new: next });

describe("an App's edits", () => {
  it("makes one that fits exactly, a replacement's dollar signs as they are", () => {
    expect(editText(QUEUE, edit("gap-2", "gap-4 $& $1"))).toEqual({
      text: QUEUE.replace("gap-2", () => "gap-4 $& $1"),
    });
  });

  it("finds the same lines at another depth, and puts the new ones at the file's", () => {
    const done = editText(
      QUEUE,
      edit(
        "{q.rows.map((r) => (\n  <li key={r.id}>{r.name}</li>",
        "{q.rows.map((r) => (\n  <li key={r.id}>\n    {r.name}\n  </li>",
      ),
    );
    expect(done).toEqual({
      text: QUEUE.replace(
        "        <li key={r.id}>{r.name}</li>",
        "        <li key={r.id}>\n          {r.name}\n        </li>",
      ),
    });
  });

  it("removes lines whole when nothing takes their place", () => {
    expect(editText("a\n    b();\n    d();\nc\n", edit("  b();\n  d();\n", ""))).toEqual({ text: "a\nc\n" });
  });

  it("never chooses between two places, exact or by their lines", () => {
    const twice = "<p>\n  one\n</p>\n<div>\n    one\n</div>\n";
    expect(editText(twice, edit("one", "two"))).toEqual({
      problem: expect.stringMatching(/more than once \(lines 2, 5\)/),
    });
    expect(editText("  a();\n  b();\n\n    a();\n    b();\n", edit("a();\nb();", "c();"))).toEqual({
      problem: expect.stringMatching(/more than once \(from lines 1, 4\)/),
    });
  });

  it("never makes an addition twice when it's sent again", () => {
    const page = "<><Header /></>";
    for (const next of ["<Header /><Summary />", "<Summary /><Header />", "<Top><Header /></Top>"]) {
      const made = editText(page, edit("<Header />", next));
      const text = "text" in made ? made.text : "";
      expect(text).toBe(`<>${next}</>`);
      expect(editText(text, edit("<Header />", next))).toEqual({ text });
    }
  });

  it("says the new text is there already, and never counts that as the change made", () => {
    const again = edit('className="grid gap-2"', 'className="grid gap-4"');
    const made = editText(QUEUE, again);
    expect(editText("text" in made ? made.text : "", again)).toEqual({
      problem: expect.stringMatching(
        /the new text already is \(line 4\): if this change was made before, leave it out/,
      ),
    });
    // The same words somewhere else on the page: the heading wasn't changed, and it's said.
    const page = "<h1>Open orders</h1><p>Closed orders</p>";
    const done = applyEdits({ "/Queue.tsx": page }, [edit("Pending orders", "Closed orders")]);
    expect(done).toMatchObject({ files: { "/Queue.tsx": page }, made: 0, problems: [expect.any(String)] });
  });

  it("shows the lines most like the ones it couldn't find", () => {
    const got = editText(QUEUE, edit("        <li key={r.key}>{r.title}</li>", "x"));
    expect(got).toEqual({
      problem: expect.stringMatching(
        /isn't in it\. Closest, lines \d+–\d+ are:\n[\s\S]*<li key=\{r\.id\}>\{r\.name\}<\/li>/,
      ),
    });
    expect(editText(QUEUE, edit("completely unrelated words", "x"))).toEqual({
      problem: expect.stringMatching(/nor anything like it/),
    });
  });

  it("makes the ones that fit, names every one that doesn't, and leaves the files it was given alone", () => {
    const files = { "/Queue.tsx": QUEUE };
    const r = applyEdits(files, [
      edit("gap-2", "gap-4"),
      edit("nowhere at all", "x"),
      { file: "/Other.tsx", old: "a", new: "b" },
      { file: "constructor", old: "a", new: "b" },
      edit('"q_open"', '"q_late"'),
    ]);
    expect(r.made).toBe(2);
    expect(r.files["/Queue.tsx"]).toContain("gap-4");
    expect(r.files["/Queue.tsx"]).toContain('"q_late"');
    expect(r.problems.map((p) => p.slice(0, 26))).toEqual([
      "edit 2 (/Queue.tsx): that ",
      "edit 3 (/Other.tsx): there",
      "edit 4 (constructor): ther",
    ]);
    expect(files["/Queue.tsx"]).toBe(QUEUE);
  });

  it("answers at once on the largest file there can be", () => {
    const big = "const a = useQuery(b);\n".repeat(2_600);
    const from = performance.now();
    editText(big, edit("const z = useQuery(y);\n".repeat(150), "x"));
    expect(performance.now() - from).toBeLessThan(1_000);
  });
});
