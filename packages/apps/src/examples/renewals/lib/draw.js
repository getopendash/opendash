import { day, many, money, moodOf } from "./words.js";
const { html } = opendash;
const time = (v) => new Date(v).getTime();
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** The first of each month between two times. */
function* months(from, to) {
  const d = new Date(from);
  for (let m = d.getUTCMonth() + 1; ; m++) {
    const at = Date.UTC(d.getUTCFullYear(), m, 1);
    if (at > to) return;
    yield at;
  }
}
const label = (at, always) => (always || new Date(at).getUTCMonth() === 0 ? `${month.format(at)} ${new Date(at).getUTCFullYear()}` : month.format(at));

/** Every renewal at its date: as tall as what it's worth, in the colour of how much it's used. Each has the whole height to point at. */
export function year(el, rows, picked, only) {
  const w = el.clientWidth;
  const tall = 82;
  const from = time(rows[0].today);
  const to = Math.max(...rows.map((r) => time(r.renews_on)));
  const most = Math.max(...rows.map((r) => r.yearly));
  const step = Math.max(2, Math.min(6, w / rows.length / 1.25));
  const wide = Math.max(1.5, step - 1.6);
  const x = (t) => ((t - from) / (to - from)) * (w - step * 2);
  let last = -step;
  const at = rows.map((r) => (last = Math.max(last + step, x(time(r.renews_on)))));
  const over = Math.max(0, last + wide - w);
  const every = w < 560 ? 3 : w < 860 ? 2 : 1;
  el.innerHTML = html`<svg width="${w}" height="116" aria-hidden="true">
    ${[...months(from, to)].map((m, i) => (i % every || x(m) > w - 60 ? "" : html`<text x="${x(m)}" y="110">${label(m)}</text>`))}
    ${rows.map((r, i) => {
      const h = Math.max(3, (r.yearly / most) * tall);
      const on = r.account_id === picked;
      return html`<rect x="${at[i] - over * (i / rows.length)}" y="${tall + 6 - h}" width="${on ? wide + 2 : wide}" height="${h}" rx="1.5" fill="${on ? "var(--ink)" : `var(--${moodOf(r)})`}" class="${only && only !== moodOf(r) && !on ? "dim" : ""}"/>
        ${on ? html`<path d="M${at[i] - over * (i / rows.length) + wide / 2 + 1} ${tall + 9}l5 7h-10z" fill="var(--ink)"/>` : ""}
        <rect data-hint="${barHint(r)}" x="${at[i] - over * (i / rows.length)}" y="0" width="${step}" height="${tall + 8}" fill="transparent"/>`;
    })}
  </svg>`;
  return at.map((a, i) => a - over * (i / rows.length) + wide / 2);
}

/** A square for each seat: used lately, taken but quiet, or empty. */
export function seats(el, c) {
  const all = c.per_seat ? Math.max(c.seats, c.people) : c.people;
  const across = Math.max(2, Math.ceil(Math.sqrt(all)));
  el.style.setProperty("--across", across);
  el.style.setProperty("--side", `${Math.min(64, Math.floor((innerWidth < 720 ? 250 : Math.min(340, innerWidth * 0.27)) / (across * 1.17)))}px`);
  el.innerHTML = html`${Array.from({ length: all }, (_, i) => html`<i style="--i:${i}" class="${i < c.seen_30 ? "here" : i < c.people ? "had" : ""}"></i>`)}`;
}

/** Their time with us: each person from joining to last seen, each open ticket while it waits, what they paid. */
export function story(el, c, events) {
  const w = el.clientWidth;
  const side = w < 560 ? 0 : 78;
  const today = time(c.today);
  const from = Math.min(time(c.customer_since), ...events.map((e) => time(e.at)));
  const to = Math.max(time(c.renews_on), today);
  const x = (v) => side + ((typeof v === "number" ? v : time(v)) - from) / (to - from) * (w - side);
  const people = events.filter((e) => e.kind === "person");
  const open = events.filter((e) => e.kind === "ticket" && e.state !== "solved");
  const solved = events.filter((e) => e.kind === "ticket" && e.state === "solved");
  const paid = events.filter((e) => e.kind === "invoice");
  let y = 34;
  const lane = (name) => {
    const head = html`<text x="0" y="${y + (side ? 5 : 0)}">${name}</text>`;
    if (!side) y += 18;
    return head;
  };
  const bar = (a, b, fill, hint, thick = 7) => html`<rect data-hint="${hint}" x="${x(a)}" y="${y - thick / 2}" width="${Math.max(thick, x(b) - x(a))}" height="${thick}" rx="${thick / 2}" fill="${fill}"/>`;
  const months_ = [...months(from, to)];
  const every = Math.max(1, Math.ceil(months_.length / Math.max(2, Math.floor((w - side) / 92))));
  const top = months_.filter((_, i) => i % every === 0 && i > 0).map((m) => (x(m) > w - 70 ? "" : html`<line x1="${x(m)}" x2="${x(m)}" y1="0" y2="999" stroke="var(--line)"/><text x="${x(m) + 6}" y="10">${label(m, true)}</text>`));
  const lanes = [];
  lanes.push(lane("People"));
  for (const p of people) {
    const here = time(p.until) >= today - 30 * 864e5;
    lanes.push(html`<line x1="${x(p.at)}" x2="${x(today)}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1.5"/>`, bar(p.at, p.until, here ? "var(--used)" : "var(--soft)", `${p.label}\nJoined ${day(p.at)}, last seen ${day(p.until)}`));
    y += 17;
  }
  y += 18;
  if (open.length || solved.length) {
    lanes.push(lane("Tickets"));
    for (const t of open) {
      lanes.push(bar(t.at, today, "var(--quiet)", `${t.label}\nWaiting since ${day(t.at)}`));
      y += 17;
    }
    for (const t of solved) lanes.push(html`<circle data-hint="${t.label}\nSolved ${day(t.until)}${t.rating ? `, rated ${t.rating} of 5` : ""}" cx="${x(t.at)}" cy="${y}" r="4.5" fill="none" stroke="var(--soft)" stroke-width="1.8"/>`);
    y += solved.length ? 34 : 18;
  }
  lanes.push(lane("Invoices"));
  for (const i of paid) {
    const wide = Math.max(3, x(i.until) - x(i.at) - 2);
    const text = `${opendash.format(i.amount)} ${i.detail} with tax`;
    lanes.push(html`<g data-hint="${text}, ${i.state === "paid" ? "paid" : "not paid"}\n${day(i.at)} to ${day(i.until)}"><rect x="${x(i.at)}" y="${y - 13}" width="${wide}" height="28" rx="7" fill="${i.state === "paid" ? "var(--ink)" : "var(--quiet)"}" stroke="var(--page)" stroke-width="1.5"/>${wide > text.length * 8 + 14 ? html`<text class="on" x="${x(i.at) + 11}" y="${y + 5}">${text}</text>` : ""}</g>`);
  }
  y += 30;
  el.innerHTML = html`<svg width="${w}" height="${y + 10}" style="overflow:hidden" role="img" aria-label="${many(people.length, "person", "people")}, ${many(open.length + solved.length, "ticket")} and ${many(paid.length, "invoice")} since ${day(from)}">
    ${top}<line x1="${x(today)}" x2="${x(today)}" y1="20" y2="${y - 14}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="2 4"/>
    ${lanes}<text x="${Math.min(x(today), w - 4)}" y="${y + 4}" text-anchor="${x(today) > w * 0.6 ? "end" : "middle"}" style="fill:var(--ink)">Today</text>
  </svg>`;
}
export const barHint = (c) => `${c.name}\n${money(c.yearly)}, renews ${day(c.renews_on)}`;
