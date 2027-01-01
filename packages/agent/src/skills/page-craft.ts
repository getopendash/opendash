import { RENEWALS_FILES, renewalsManifest } from "@opendash/apps/examples";
import { PAGE_DTS } from "@opendash/apps/kit-reference";
import type { BuiltinSkill } from "./index";

/** The example's manifest as the skill shows it: its SQL named, not written out. */
const manifest = () => {
  const { datasets, ...rest } = renewalsManifest("<the source's id>");
  const short = Object.fromEntries(
    Object.entries(datasets ?? {}).map(([name, d]) => [name, { ...d, ...("sql" in d ? { sql: "select …" } : {}) }]),
  );
  return JSON.stringify({ ...rest, datasets: short }, null, 1);
};

/** The example in two files, each short enough to be read in one go: what it says and how it looks, then its scripts. */
const LOOK = (file: string) => !file.endsWith(".js") || file === "/lib/words.js";
const shown = (which: (file: string) => boolean) =>
  Object.entries(RENEWALS_FILES)
    .filter(([file]) => which(file))
    .map(([file, source]) => `## ${file}\n\n\`\`\`${file.slice(file.lastIndexOf(".") + 1)}\n${source.trim()}\n\`\`\``)
    .join("\n\n");

/**
 * How an App is written: a web page in HTML, CSS and a script, with one object for its data. The look is the
 * analyst's, for this subject; what's here is what the frame allows, how the data arrives, and one App made well, whole.
 */
export const pageCraft: BuiltinSkill = {
  name: "page-craft",
  title: "Page craft",
  version: 4,
  description:
    "Writing or changing an App's page: HTML, CSS and JavaScript, the opendash object its data comes through, light and dark, small screens",
  body: `An App is a web page. Write it the way you'd write one by hand: any layout, any look, your own type sizes, colours, drawings and motion. Nothing of OpenDash's is on it unless you put it there.

## Files

- \`/index.html\`: the page's markup, whole, with a \`<link rel="stylesheet" href="styles.css">\` and a \`<script src="app.js">\`.
- \`/styles.css\`: its look. A \`<style>\` in the page works too. Tailwind classes used in the markup or the scripts are compiled for you; plain CSS is just as good.
- \`/app.js\`: what makes it live, plain JavaScript. It imports your own files (\`import { say } from "./lib/words.js"\`); keep drawing and wording in \`/lib\` once \`/app.js\` passes about 200 lines.

The page is closed off, and the save says so where you forget: nothing loads from outside (no script, font, image or stylesheet by address, no \`fetch\`), no \`<a>\`, \`<form>\`, \`<iframe>\`, \`<audio>\` or \`<video>\`, no \`onclick="…"\` (use \`addEventListener\`), no \`location\`, no storage. Whatever is pressed is a \`<button>\`. Draw pictures and icons as inline SVG, or a \`<canvas>\`.

## Type, light and dark

Geist and Geist Mono are there (\`font-family: Geist, sans-serif\`, every weight from 100 to 900); any other face is one the person's computer has. The page opens in their theme: keep your colours in variables, once for light, once for dark, and look at both.

\`\`\`css
:root { --page: …; --ink: …; --soft: …; --line: …; }
:root[data-theme="dark"] { --page: …; --ink: …; --soft: …; --line: …; }
\`\`\`

OpenDash's own pieces (\`opendash.draw\`, \`opendash.chart\`) take \`--background\`, \`--surface\`, \`--foreground\`, \`--muted\`, \`--border\`, \`--accent\` and \`--chart-1\` to \`--chart-6\` from your \`:root\`. Set them to your colours when you use a piece.

## Its data

\`\`\`ts
${PAGE_DTS.trim()}
\`\`\`

- \`tell\` runs often: first with \`status: "loading"\`, again when the answer is in, again whenever it changes. Draw from it, don't add to what's there. Say what's loading in the shape of what's coming, say an error in words with a way to try again (\`q.retry\`), and say so when there's nothing. An answer that isn't in yet is not an empty one: never write "none" or 0 from it. A new answer has new rows: remember a record by its key, not by its row.
- Write into the page with \`opendash.html\`, so a name with a \`<\` in it stays a name. Keep an input outside anything you write again on a new answer, or the person loses what they were typing.
- A record's own queries (\`"record"\` in the manifest) answer for the record you ask: \`const story = opendash.query("q_story", draw, { record: id }); story.ask({ record: next })\`.
- Work is the team's: \`q.work.of(id)\` says who has it, \`q.work.set(id, { ownerId: q.work.me })\` from a press. Show the buttons when \`q.work.canWork\`.
- An element you give to \`opendash.draw\` is the piece's: put nothing else in it.
- Ask for what a screen needs together, as the script starts. A query that waits for another's answer makes the person wait twice.

## What's pressed, pointed at and typed in

Write the plain element and style how it looks closed: OpenDash does what the browser does badly, in your page's type, colours and corners. Don't build your own menu, calendar, tooltip or toast.

- **A choice from a list** is a \`<select>\`. Its menu opens in your look, by mouse and by keyboard, with a search from nine choices on. \`data-note\` on an option is a second word beside it (the plan, how many they have); a first \`<option value="" hidden>Give to…</option>\` is what it says before anything is chosen.
- **A day** is an \`<input type="date">\`: a month opens, held to its \`min\` and \`max\`. An empty one opens on today's month, or on the day in \`data-start="2026-10-07"\`: give it the data's last day when that is well before today.
- **What a mark is**: every bar, dot, square and line that stands for a record or a number has \`data-hint="Maya Chen\\nJoined May 4, last seen Oct 2"\`, the name first, then the figures. It shows at once, and by keyboard on what takes the focus. Thin marks get a see-through shape over them, as tall as the drawing, with the hint on it. So does a button that is only an icon.
- **One record beside the list** is a \`<dialog data-side>\` opened with \`showModal()\`: it slides in, holds the focus, and closes with Escape or a press beside it. Give it a button that closes it as well. A \`<dialog>\` without \`data-side\` stands in the middle.
- **After a save** OpenDash says what was kept, with Undo, or why it wasn't, with Try again. Say the record's name as the third word: \`q.work.set(id, { status }, row.name)\`. Write no "Saved" of your own. The same for a list that couldn't change: it says why over the page.
- **Copying** is \`navigator.clipboard.writeText(text)\` from a press, text only. OpenDash says what was copied; write no "Copied" of your own.
- **A filter** the page asks with is \`q.ask({ where: [["month", "=", "2026-05"]] })\` on a query whose rows take conditions; \`where: []\` shows all again. What's chosen stays readable on the page, with a way back to all.
- **Written again, kept in place**: when you write a part of the page again, the focus, half-typed words, an open menu and the scroll stay where the person had them. Give a field a \`name\`, and each row its record's key in \`data-id\`: that's how a half-written note goes with its own customer when the rows change places.

Four states that are not one: at rest, pointed at, the keyboard's focus, and chosen. Pointed at is a shade; chosen is unmistakable without the pointer and has \`aria-pressed\`; the focus is a ring on a button, and on a field its own line or border darkened, never a second box around it. Nothing on the page moves when something is pointed at. Controls that stand in a row have one height and one corner. What can't be pressed now looks it, and a save button is there once there's something to save.

## Numbers

Every number on the page comes from an answer: a row's own value, or one worked out from its rows in the script. Never type one in, not in the markup and not as an example; the save refuses money, percentages, decimals and separated thousands written in text. A total over many rows is a query of measures.

Every figure a query of measures gives opens the rows behind it, in a list OpenDash draws beside the page: sorted, searched, added up, with how it's counted. People press the number and the drawing alike, so give both:

- In words, draw it: \`q.show(row, "paid", "money")\`.
- A mark you drew (a bar, a dot, a slice, a square of a calendar, a cell, a whole row) takes it in its tag, beside its hint: \`<rect \${q.opens(row, "paid", "money")} data-hint="September\\n$424,581" …>\`. The see-through shape over a thin mark takes both. Put nothing else that is pressed inside it.
- A chart takes it as its third argument: \`opendash.chart(el, option, (p) => q.opens(p.index, "paid", "money"))\`; with several series, \`(p) => q.opens(p.index, ["paid", "late"][p.series])\`. \`p.index\` is the point's place in the series' data, so give the row itself when you sorted it: \`q.opens(sorted[p.index], "paid")\`.

Give the row, not its number, wherever you sorted or filtered. A total you add up takes the rows it's made of, and adds them: \`q.show(q.rows.filter((r) => r.status === "open"), "paid", "money")\`, in \`q.opens\` too (counts and sums only). A share or a difference has no rows of its own: let the figures it's made of open theirs. A query that lists records opens nothing, so what a record adds up to (the ten biggest customers and what each paid) comes from a query of measures by it: \`"by": ["account_id", "name"]\`, \`"sort": ["-paid"]\`, \`"limit": 10\`. Where pressing a mark already does something better here (opens that customer, narrows the list), keep that, and let its figure in words open the rows.

## More than one page

Each page gets the same care as the first: its own subject, its own sentence and its own drawing, in the App's one set of colours and type. A big headline over a row of equal tiles over a table, page after page, is a report, not a design. Twelve months are one drawing (a line of the year, tall where the money is), not twelve boxes; who has what is the people with their work beside them, not a box a status with $0 in most of them. A table is right for finding and comparing rows: give its columns room on both sides, and put words and numbers that belong together in one column. Fewer pages made well beat five that look the same.

## Small screens

It's seen full width, in a smaller window (1000px), beside the analyst (600 to 800px) and on a phone (390px). Labels along a scale are left out where there's no room for them. In here \`@media (max-width: …)\` is the page's own width. Grid columns that hold text or a drawing are \`minmax(0, 1fr)\`; a drawing sized in pixels is drawn again when its room changes (\`ResizeObserver\`).

## Before you save

- Press everything once in your head: what does it ask, what changes, what if the answer fails? Then \`app_check\` presses one of each for you and says what failed, what did nothing, which drawing has no hint and which figure opens nothing.
- Real elements: buttons, headings, lists, a label on every input. Anything done with the pointer is done with the keyboard too. A colour that means something is also said in words.
- Motion that helps the eye follow a change, off under \`prefers-reduced-motion\`.
- Look at it as someone who opens it for the first time: what do they see first, and is it what they came for?

One App made well, whole: /skills/opendash/page-craft/example.md (how it was decided, its words and its look), then example-scripts.md beside it. Read them before your first page in a conversation.`,
  references: [
    {
      file: "example.md",
      title: "Page craft: one App, whole",
      body: `# Renewals: one App, whole

For whoever keeps yearly customers. Read it for how it was decided and how the code is put together. Its layout, colours and words are its own: a page about something else that comes out looking like this one was copied, not designed.

How it was decided:
- **One subject.** They prepare one conversation at a time, so one customer fills the page, name first and very large. The other customers are a thin year of bars above, there to move along, not a table.
- **Said, not labelled.** What matters about the customer is three sentences a colleague would say out loud, the figures in bold, not a row of boxes with a number in each.
- **A drawing of the thing itself.** They pay for seats, so the seats are drawn, one square each: used, taken, empty. You see the empty ones before you read how many. Their history is lines from the day each person joined to the day they were last seen.
- **One idea for colour.** The panel takes the colour of how much the customer uses what they pay for, and the year above uses the same three. Everything else is black on white, so the colour is always news.
- **What to do next, and what it's worth.** Each step comes from this customer's own numbers, the most money first. Then a button to take it on, and a line to leave the team a note.

What to take is the method: find the one thing the page is about, say it in words, draw it in its own shape, give colour one meaning, and end in what to do.

## The manifest

\`\`\`json
${manifest()}
\`\`\`

${shown(LOOK)}

Its scripts that draw and listen: /skills/opendash/page-craft/example-scripts.md.
`,
    },
    {
      file: "example-scripts.md",
      title: "Page craft: the example's scripts",
      body: `# Renewals: the scripts

\`/app.js\` asks and listens; \`/lib/draw.js\` draws the year, the seats and the history. The words are in example.md.

${shown((file) => !LOOK(file))}
`,
    },
  ],
};
