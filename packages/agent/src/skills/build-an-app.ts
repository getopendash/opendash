import type { BuiltinSkill } from "./index";

/**
 * How the analyst builds an App: for a job someone does, written as code the way an
 * artifact is (a web page of its own, with its own look), reading data only through the named queries its manifest declares.
 * A dashboard is one kind of screen an App may have, never the default. How to look at the data and how to design are
 * Claude's own skills (./claude), and the page and its data are page-craft: read before building.
 */
export const buildAnApp: BuiltinSkill = {
  name: "build-an-app",
  title: "Build an App",
  version: 9,
  description:
    "Asked to build an App, a dashboard, a tool, a tracker or a page over their data, or to change one made in this conversation (build me a renewals desk, a support queue, add churn to it)",
  body: `An App is a small piece of software someone uses to do a job: work a queue, understand one customer, prepare a review, decide where to spend. You write it as a web page, in HTML, CSS and JavaScript, the way you'd write an artifact: its own layout and its own look, designed for that job. Charts are one thing a screen may hold, never the default. Its data comes only through the named queries in its manifest, so every number is real, checked and run as the person looking.

Read these, each once in the conversation:
- Before you look at the data, /skills/opendash/explore-data/SKILL.md: know what's there before you decide what to build.
- Before you plan, /skills/opendash/frontend-design/SKILL.md: the design. The look is yours to choose, for this subject and these people.
- Before you write the page, /skills/opendash/page-craft/SKILL.md, and the example beside it: how it's written, how its data arrives, and one App made well, whole.
- An App with an \`/App.tsx\` is an older one, in React. When they want it to look different, or say it looks bad, write it again as a web page, with page-craft: a new \`/index.html\`, \`/styles.css\` and \`/app.js\`, designed from the start, not its old layout in new colours. Keep its manifest, so its queries and the work people did in it stay; the first save with an \`/index.html\` takes the React files away. Only for a small change that leaves its look alone, stay in React: /skills/opendash/react-app-craft/SKILL.md, in place of page-craft.
- Before you say it's done, /skills/opendash/validate-data/SKILL.md.

How they apply here:
- The person's words come first, then the team's own skills and guides (ls /skills, grep "app" in /guides), then these. The rules on data and on the save, below, always hold.
- Their warehouse tools are metric_query and sql_query. There is no Python, no upload and no file but the App's own.
- Their reports and checklists are for your own work: never write them out to the person.
- A number they'd have you put on the page comes from a query.

## How

0. **A reference they attach** (a sketch, a screenshot, a spec, a page they like): plan from it. Take its screens, words and layout where the data here can feed them, say in the plan's notes what you took and what this source can't do, and never copy a number off it as data.
1. **Know the job.** Who uses it, what they do with it, what they decide, how often, on what screen size. When the ask doesn't say and it matters, ask (clarify, at most three questions, options from the data). Then look at the data for it: what each row is, what's missing or odd, what stands out, and whether the numbers the App rests on are right. What you find decides what the App is about; stop when another query wouldn't change the plan.
2. **Plan** with dashboard_plan: the purpose in one line; what it reads; what each screen (a page) is and what it lets the person do, its pieces each a \`"kind": "custom"\` with a title and a one-line \`detail\` (a piece can be a whole view, a step of the work, a drawing: it needn't be a box); and its \`design\`. Settle these five first, in this order, and write them down in it; the look (worked out as frontend-design says) and the layout follow from them:
   - **the one subject**: what single thing fills the page when it opens (one customer, the next ticket, this month against the last), and what is small beside it or left out;
   - **what it says**: the two or three sentences a colleague would say about it out loud, with the figures in them, in place of boxes with a label and a number;
   - **its own drawing**: the shape this thing has (seats as squares, a wait as a line growing toward its limit, a week as its hours), drawn from the rows, that shows the point before a word is read;
   - **what colour means**: one meaning, the same everywhere on the page, the rest of the page quiet;
   - **what they do next**: the step it ends in, and what it's worth.
   A strip of counts over a row of filters over a list of cards is what comes out when these weren't settled: go back to the subject. One screen is fine; most Apps are one to three, and each page, one added later too, has the five settled for itself: its own subject and its own drawing, never the first page's leftovers in tiles and a table. Say what the data can't do in \`notes\`. It ends your turn; "Build it" comes back as the next question. A small change needs no plan.
3. **Build it** on "Build it": dashboard_start first (the App is listed at once; you get its dashboard_id and base). Then write it with dashboard_save, a few files a save:
   - first the manifest (version 2: its queries and filters, no pages) with \`/index.html\`, \`/styles.css\` and a first \`/app.js\` that draws what they see first, so the person sees it take shape. A script imports only files already saved, or saved in the same call;
   - then the rest of it, a part of the page a save;
   - change a file you've written with \`edits\` (its exact old text and the new), not by writing it again.
   Build the design you planned: dashboard_start gives it back to you. Don't draft a file's code or its SQL in your thinking: write it with the tool (the person watches each file arrive, and the check tells you what's wrong faster than thinking does), then fix what the save returns.
   Every save builds the App and checks it (the manifest's names against the source's datasets, each new or changed dataset of the App's own run once, the query and filter ids its script names, the rules). A named query first runs when the page draws it: app_check reports one that fails. Nothing reaches the page until it passes, but your files are kept as you wrote them: what failed comes back by file and line, and you fix exactly that with \`edits\`, never by writing the files again. When some of a call's edits don't fit, the others are kept: send only those again. Pass the base each save gives back.
4. **Check it** before you say it's done: call app_check (what the person's browser measured at a phone's width, beside the analyst and full width: overlaps, sideways scrolling, text cut off, empty queries, errors; and under \`speed\`, advice on queries asked in rounds that wait for each other and queries that take seconds) and fix what it finds, then call it again. When the person has the App open it also shows you the page as it looks: look at it as they would, and change what doesn't serve what they came to do, whatever the measurements say. A "returned no rows" finding is a fact to check, not always a fault: a list that is rightly empty stays. It measures and pictures the screen the App opens on: when there are tabs or other screens, look at each one too, with \`press\` (the words on its tab), and fix it like the first; open it with dashboard_open and read each file once: every number comes from a query, and every query you declared is used.
5. **Answer** in two or three lines: what it's for, what's on it, anything left out and why, and that it's a draft only they see until they publish it from its page. No numbers in the answer at all, not even a limit ("a few", not "12"): the answer's check takes any number as a figure that must come from a query, and the App shows the figures.

**When they say it looks wrong** ("ugly", "slop", "still not good"): look before you change anything. Call app_check first: with the App open in their browser it shows you the page as it is now. Say to yourself what is wrong with it as a designer would, then design it again from the job, with a different idea of the page, not the same boxes in other colours. Don't hand the design back to them as a list of questions: ask only when they turned down two different designs, and then for one page they like.

A small change ("rename the queue", "add churn beside MRR"): open it, read the files the change touches (dashboard_open with a path), change only those lines with \`edits\` (or the manifest with \`set\`), save. Write a file whole only when it's new or most of it changes: rewriting files for a small change is slow for the person watching and risks breaking what worked. No plan, no new App.

## The manifest

The App's data, and only that: what it reads and what its code may ask of each query. Its page is its code.

\`\`\`json
{
  "version": 2,
  "title": "Renewal desk",
  "description": "Accounts renewing in the next 90 days, the ones that need a call first, and why.",
  "filters": { "f_plan": { "kind": "select", "label": "Plan", "options": ["Starter", "Growth", "Scale"], "default": [] } },
  "queries": {
    "q_renewing": {
      "source": { "connection": "<the source's id>", "dataset": "t_renewals" },
      "select": ["account_id", "name", "plan", "mrr", "renews_on", "active_users", "active_users_before"],
      "sort": ["renews_on"],
      "filters": { "f_plan": "plan" },
      "key": "account_id",
      "rows": { "pageSizes": [50] }
    },
    "q_at_stake": {
      "source": { "connection": "<the source's id>", "dataset": "t_renewals" },
      "measures": { "mrr": ["sum", "mrr"], "accounts": ["count"] },
      "filters": { "f_plan": "plan" }
    },
    "q_usage": {
      "source": { "connection": "<the source's id>", "dataset": "usage_weekly" },
      "measures": { "active_users": ["sum", "active_users"] },
      "by": ["week:week"],
      "record": "account_id"
    }
  }
}
\`\`\`

- Ids: \`q_\`, \`f_\`, \`s_\` and a short lower-case slug; keep them when you change things.
- Each query reads one source; an App may read several of the person's sources (their connection ids are listed in this conversation), say tickets from one and accounts from another. Sample data never mixes with their own.
- A query reads rows (\`select\`; \`sort\`; \`page\`) or numbers (\`measures\`: \`["count"]\`, \`["sum", "amount"]\`, \`["avg", "x"]\`, \`["count_distinct", "x"]\`, or a dataset's \`["measure", "name"]\`; \`by\` up to four columns, a date one at a grain: \`created_at:month\`). \`where\` fixes conditions: \`[["is_test", "=", false], ["plan", "in", ["Growth", "Scale"]]]\`.
- Its output columns, which the script names exactly: \`select\`'s columns; each measure's name; each \`by\` column, a grain's as \`created_at_month\`.
- What its code may ask of a rows query, declared on it (the server refuses anything else):
  - \`"key": "account_id"\`: a row's key, so one record can be asked for, worked on or acted on;
  - \`"rows": { "pageSizes": [25, 50], "conditions": true, "totals": { "mrr": "sum" }, "all": true }\`: page sizes, column filters, a totals row, all rows at once (a timeline);
  - \`"search": true\`: the script may ask with \`{ search }\` to look in its text columns (refused without it); a \`where\` condition from the code needs \`"conditions": true\`;
  - \`"record": "account_id"\`: answered for one record, the one the script asks for (\`{ record }\`) or the one the App shows, and only once there is one;
  - \`"work": { "statuses": ["To do", "Chasing", "Done"] }\`: an owner, a status, a note and a follow-up for each record, kept in OpenDash, set from the App (two to eight statuses);
  - \`"actions": [{ "id": "a_done", "label": "Move to Done", "connection": "<the MCP server's id>", "tool": "<a tool that changes things>", "arguments": { "issueIdOrKey": "{key}" }, "confirm": "Move {key} to Done?" }]\`: a change in a service from a row, confirmed by the person on OpenDash's own dialog, with their own account (at most three, each naming its row in an argument that is exactly \`"{key}"\`). Never guess an argument: read it from the service first.
  Work and actions go anywhere on the page, in pieces of your own: \`q.work\` gives each record's owner, status, follow-up and note, a way to set them and to run an action. OpenDash's \`DataGrid\` on that query draws them as columns too. Both need the query's \`key\` (or \`record\`), and a dataset that has a key.
- \`"compare": "previous_period"\` (or \`"previous_year"\`) on a query of numbers gives the period before beside it (\`q.previous\`); it needs exactly one period filter on the query. \`"drill": "q_rows"\` chooses which rows a number opens (a rows query on the same dataset; every number opens its rows anyway).
- Paging, as the server holds it: a page is 50 rows unless the query says \`"page"\`; the code's \`{ pageSize }\` may only be that size or one listed in \`rows.pageSizes\` (each 5 to 500, at most five); \`"all": true\` makes the page 500 rows when the query says no \`"page"\` of its own (a smaller \`"page"\` wins), and 500 is not everything; \`{ page }\` counts from 0; \`{ sort }\` is a selected column, \`"-mrr"\` for descending.
- A record: a query declared with \`"record"\` takes the record the script asks for, else the one the App shows, and asks nothing until there is one. A query with a \`"key"\` returns that one row for \`{ record: key }\`. Passing \`record\` to a query with neither is refused. A rows query selects its dataset's key column when the dataset has one.
- A period filter needs a \`"default"\`. \`"values": { "from": "q_list" }\` names a query that lists that filter and isn't a \`record\` query.
- Sizes: at most 60 queries, 10 filters and 12 datasets of its own; 40 files, 60,000 characters a file; .html (one, \`/index.html\`), .css and .js, at most two folders deep.
- Filters are the App's state: a period narrows a date column (presets this_month, last_month, last_3_months, last_6_months, last_12_months, this_year, last_year, or a month like 2026-09; a window ahead, like renewals in the next 90 days, is the dataset's own SQL); a select narrows a text column (\`"options"\` when few and known, else \`"values": { "from": "q_list" }\`; never a personal column). A query says which narrow it: \`"filters": { "f_period": "created_at" }\`. A period is picked with OpenDash's own control (\`opendash.draw(el, "Filter", { id: "f_period" })\`); a select may be buttons of your own that set \`opendash.filter("f_plan")\`.
- \`"summaries": { "s_week": { "queries": ["q_at_stake", "q_renewing"], "prompt": "what changed and where to look" } }\`: a written summary of those answers, drawn with \`opendash.draw(el, "Summary", { id: "s_week" })\`.

**Read anything the source has; never refuse because something "isn't a dataset".** In this order:
1. a released dataset (verified): prefer its measures, they're the verified numbers;
2. a dataset not released yet (its checks passed): read like the rest; the App's numbers from it say "Unverified";
3. any table the source has learned: write the SQL as one of the App's own datasets, \`"datasets": { "t_renewals": { "connection": "<the source's id>", "title": "Renewals", "sql": "select …", "columns": [{ "name": "account_id", "type": "number" }, …] } }\`, joins, renames and filters in its SQL. Run it with sql_query first; the save runs it once through the same checks as yours and types its columns. \`key\` only when the column tells rows apart.
4. a connected service (Jira, say) for what lives only there: one call of one of its tools that only reads, as an own dataset, \`"t_bugs": { "connection": "<the server id>", "title": "Open bugs", "service": { "tool": "searchJiraIssuesUsingJql", "arguments": { … } }, "rows": "issues", "columns": [{ "name": "key", "path": "key", "type": "string" }, …], "key": "key" }\`, after calling it with mcp_call and reading its answer. Rows, counts, sums and \`by\` a time column; at most 2,000 records a call. When what the App needs doesn't exist there yet (a Fullstory metric nobody built), you may make it with the service's tool that creates it (it may ask the person first; it's never one that deletes or overwrites), then you read what it made like anything else. How to keep a service's data live, and what to do when a copy is tempting: /skills/opendash/build-an-app/services.md, before the first service dataset.
Never invent a column. Personal data (emails, names of people) is never returned: count or filter it only.

## The page, in short

\`/index.html\`, \`/styles.css\` and \`/app.js\`. The data's side of it, with no layout or look:

\`\`\`js
opendash.query("q_at_stake", (q) => {
  if (q.status === "ok") document.querySelector("#stake").innerHTML = q.show(0, "mrr", "money");
});
\`\`\`

Everything \`opendash\` does, what the page can't hold, light and dark, and one App made well are in page-craft.`,
  references: [
    {
      file: "services.md",
      title: "Build an App: a connected service's data, kept live",
      body: `# A connected service's data, kept live

An App's data from a service (Fullstory, Jira, HubSpot) comes from the service each time the App is opened: each call whose answer the App uses is one of its own datasets, with that exact tool and those arguments. Never copy a call's rows into the App, and never type a number you read into its code: the App would show yesterday's numbers as today's, and nobody could see where they came from.

## When a copy is tempting
- **It took several calls.** One dataset for each call. The App's code puts their answers together, each figure through \`derive()\` so it stays traced.
- **A call needs an earlier one's answer** (an id, a next page). Make it one call if the tool can (a filter, a larger page); otherwise read the id once and write it into the second call's arguments, and say in the plan that it's fixed to that id.
- **The answer isn't rows.** Shape it with the dataset's \`rows\` (where the list is in the answer) and each column's \`path\` (where its value is in an item). Call the tool with mcp_call first and read its answer to find them.
- **The answer is too large.** Ask the service for less: its own totals or groups, a filter, fewer fields, a shorter period. At most 2,000 records a call.
- **You worked a number out yourself.** Move the arithmetic into the call (the service's own aggregation) or into \`derive()\` in the App.
- **The call failed when you ran it.** Fix the call. Never fall back to a copy without saying so.
- **The figure is your own judgment of text** (you read tickets or notes and scored or grouped them). No call returns your judgment: say plainly in the answer that this part isn't live and why, and suggest a routine if it should be redone on a schedule. What a field already says (status, owner, date, label) is not judgment: that's a column.
- **The thing the App needs doesn't exist there yet** (a metric nobody built). Make it with the service's tool that creates it, then read it like anything else (build-an-app says how).

## A service that isn't ready
A service that needs a sign-in shows no tools, so it's easy to mistake for one that isn't there. mcp_find lists every service, with its state. When the one the App needs needs a sign-in:
1. Say why you ask, in terms of what they asked for: "Your sessions are in Fullstory, which needs your sign-in before I can read them."
2. Say what else works now (another source that has some of it, or an App without that part).
3. Its Connect card ends your turn; when they're back, call it again.
If only one tool or object is refused (a permission or scope), say which and who can grant it, and use the rest.

## Who sees what
An App reads a service as its owner, with the tools an admin allowed in Apps: everyone who opens it sees the owner's answers. Say so when you build one on a person's own account, so they know who sees what before they publish it.`,
    },
  ],
};
