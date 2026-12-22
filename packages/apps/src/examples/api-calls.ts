/**
 * The App API used call by call, on the support desk's manifest: plain elements, no layout and no look, so what's copied
 * from it is how to ask for data and never how a page should be arranged. The tests build it; the skill shows it.
 */
export const API_CALLS_FILES: Record<string, string> = {
  "/App.tsx": `import { Chart, DataGrid, derive, Filters, format, Source, useQuery, useRecord, Value } from "@opendash/app";
import { Ticket } from "./components/Ticket";

export default function App() {
  // Numbers: one row, a cell for each measure. Both queries are asked at once.
  const open = useQuery("q_open");
  const urgent = useQuery("q_urgent");
  // Rows: a page of them, each named by the query's own columns.
  const queue = useQuery("q_queue", { pageSize: 25 });
  const [picked, pick] = useRecord();
  // A number worked out from others stays traced to them.
  const share =
    open.status === "ok" && urgent.status === "ok"
      ? derive("Urgent share", [urgent.cell(0, "urgent"), open.cell(0, "open")], (u, all) => (all ? u / all : 0))
      : null;
  return (
    <main>
      <Filters />
      <p>
        <Value of={open.status === "ok" ? open.cell(0, "open") : null} /> open,{" "}
        <Value of={share} format="percent" /> of them urgent
      </p>
      <Source query="q_open" />
      {queue.status === "error" ? (
        <p>
          The tickets didn't load: {queue.error}{" "}
          <button type="button" onClick={queue.retry}>
            Try again
          </button>
        </p>
      ) : null}
      {queue.rows.map((row) => (
        <button
          key={String(row.id)}
          type="button"
          aria-current={picked === row.id ? "true" : undefined}
          onClick={() => pick(row.id as string | number)}
        >
          {String(row.priority)}, since {format(row.created_at, "date")}
        </button>
      ))}
      <Ticket picked={picked} />
      <Chart query="q_week" type="bar" x="created_at_week" y={["tickets"]} title="Tickets by week" />
      <DataGrid query="q_all" filterable columns={[{ column: "priority" }, { column: "created_at", format: "date" }]} />
    </main>
  );
}
`,
  "/components/Ticket.tsx": `import { useQuery, useWork } from "@opendash/app";

/** One record, asked for by its key, and the work on it: the query declares "key" and "work". */
export function Ticket({ picked }: { picked: string | number | null }) {
  const q = useQuery("q_queue", { record: picked });
  const work = useWork(q);
  if (picked === null) return <p>Pick a ticket.</p>;
  if (q.status === "loading" && !q.rows.length) return <p aria-busy="true">Loading the ticket</p>;
  const [row] = q.rows;
  if (!row) return <p>This ticket is closed.</p>;
  const now = work.of(picked);
  return (
    <>
      <p>
        Came in by {String(row.channel)}. With: {now.owner ?? "no one yet"}. Stands at: {now.status ?? "not started"}.
      </p>
      {work.canWork && now.ownerId !== work.me ? (
        <button
          type="button"
          disabled={work.saving(picked)}
          onClick={() => work.set(picked, { ownerId: work.me, status: work.statuses[0] })}
        >
          I'll take it
        </button>
      ) : null}
      {work.error ? <p role="alert">{work.error}</p> : null}
    </>
  );
}
`,
  "/styles.css": `/* Your own colours, for the page and for the kit's pieces. */
:root:root,
:root[data-theme]:root {
  --accent: #0b6e4f;
  --chart-1: #0b6e4f;
}
`,
};
