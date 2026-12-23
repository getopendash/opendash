import { barTip, seats, story, year } from "./lib/draw.js";
import { day, many, money, MOODS, moodOf, next, say } from "./lib/words.js";
const { html, format } = opendash;
const $ = (id) => document.getElementById(id);

let renewals = null; // the whole answer, with the team's work
let rows = [];
let at = []; // where each renewal's bar stands
let c = null; // the customer on the page
let events = null; // what happened with them
let only = null; // one mood, when asked for

const past = opendash.query("q_story", (q) => {
  if (q.status === "error") {
    $("story").innerHTML = html`Their history didn't load: ${q.error} <button type="button">Try again</button>`;
    $("story").lastElementChild.onclick = q.retry;
  }
  if (q.status !== "ok" || !c || String(q.record) !== String(c.account_id)) return;
  events = q.rows;
  drawCustomer();
}, { record: 0 });

opendash.query("q_soon", (q) => {
  if (q.status === "ok") $("ahead").innerHTML = html`<b>${q.show(0, "customers")} customers</b> renew in the next 90 days, worth <b>${q.show(0, "worth", "money")}</b> a year`;
});

opendash.query("q_renewals", (q) => {
  if (q.status === "error") {
    $("when").textContent = "";
    $("say").innerHTML = html`The renewals didn't load: ${q.error} <button type="button">Try again</button>`;
    $("say").lastElementChild.onclick = q.retry;
  }
  if (q.status !== "ok") return;
  renewals = q;
  rows = q.rows;
  if (!rows.length) $("when").textContent = "No customer pays by the year, so nothing renews.";
  else if (!c) pick(rows.find((r) => String(r.account_id) === String(opendash.record)) ?? soonest());
  else {
    c = rows.find((r) => r.account_id === c.account_id) ?? c; // a new answer has new rows
    drawHold();
  }
});

/** Where the page starts: the largest renewal of the next 90 days. */
const soonest = () => rows.filter((r) => r.days_left <= 90).sort((a, b) => b.yearly - a.yearly)[0] ?? rows[0];

function pick(customer) {
  if (!customer || customer.account_id === c?.account_id) return;
  c = customer;
  events = null;
  opendash.record = c.account_id;
  past.ask({ record: c.account_id });
  $("note").classList.remove("changed");
  $("note").firstElementChild.value = renewals.work.of(c.account_id).note ?? "";
  seats($("seats"), c);
  drawYear();
  drawCustomer();
  drawHold();
}

function drawYear() {
  if (!c) return;
  at = year($("year"), rows, c.account_id, only);
  $("year").setAttribute("aria-valuemax", rows.length);
  $("year").setAttribute("aria-valuenow", rows.indexOf(c) + 1);
  $("year").setAttribute("aria-valuetext", barTip(c));
  $("moods").innerHTML = html`<span>Who signed in over the last 30 days:</span>${Object.entries(MOODS).map(([mood, text]) => {
    const of = rows.filter((r) => moodOf(r) === mood);
    return html`<button type="button" data-mood="${mood}" aria-pressed="${only === mood ? "true" : "false"}"><i style="background:var(--mood)"></i>${text} <b>${money(of.reduce((n, r) => n + r.yearly, 0))}</b></button>`;
  })}`;
}

function drawCustomer() {
  const waiting = events?.find((e) => e.kind === "ticket" && e.state !== "solved");
  const unpaid = events?.find((e) => e.kind === "invoice" && e.state !== "paid");
  $("customer").dataset.mood = moodOf(c);
  $("when").innerHTML = html`Renews on ${day(c.renews_on)}, in ${many(c.days_left, "day")}`;
  $("name").textContent = c.name;
  $("say").innerHTML = say(c, waiting);
  const taken = c.people - c.seen_30;
  const empty = c.per_seat ? c.seats - c.people : 0;
  $("key").innerHTML = html`
    <span><i class="here"></i>${format(c.seen_30)} signed in lately</span>
    ${taken ? html`<span><i class="had"></i>${format(taken)} with an account, not seen</span>` : ""}
    ${empty > 0 ? html`<span><i></i>${many(empty, "empty seat")}</span>` : ""}
    ${empty < 0 ? html`<span>${many(-empty, "person", "people")} more than they pay for</span>` : ""}`;
  $("next").innerHTML = html`${next(c, waiting, unpaid).map(([, worth, of, title, why]) => html`
    <li><p class="worth">${worth}</p><p class="of">${of}</p><h4>${title}</h4><p>${why}</p></li>`)}`;
  const months = Math.round((new Date(c.today) - new Date(c.customer_since)) / 2629800000);
  $("facts").innerHTML = html`
    <div><dt>Plan</dt><dd>${c.plan}</dd><p>${c.per_seat ? `${money(c.yearly / c.seats)} a seat each year` : "One price for the whole team"}${c.discount_pct ? `, after ${format(c.discount_pct)}% off` : ""}${c.currency === "USD" ? "" : `. Billed in ${c.currency}, shown in dollars at the latest rate`}</p></div>
    <div><dt>Customer for</dt><dd>${months < 24 ? many(Math.max(1, months), "month") : many(Math.round(months / 6) / 2, "year")}</dd><p>Since ${day(c.customer_since)}</p></div>
    <div><dt>Support rating</dt><dd>${c.ratings ? `${format(c.rating)} of 5` : "None"}</dd><p>${c.ratings ? `From ${many(c.ratings, "rating")} on ${many(c.tickets, "ticket")}` : `${many(c.tickets, "ticket")}, none rated`}</p></div>
    <div><dt>Company</dt><dd>${c.industry}</dd><p>${c.employee_band ? `${c.employee_band} people, ` : ""}${new Intl.DisplayNames("en", { type: "region" }).of(c.country)}</p></div>`;
  if (events) story($("story"), c, events);
  else $("story").textContent = "";
}

/** Who's on it and how far they are: the team's own record, kept in OpenDash. */
function drawHold() {
  const { work } = renewals;
  const now = work.of(c.account_id);
  $("note").hidden = !work.canWork;
  if (!$("note").classList.contains("changed")) $("note").firstElementChild.value = now.note ?? "";
  $("hold").innerHTML = work.error
    ? html`<p role="alert">${work.error}</p>`
    : !now.owner
      ? work.canWork ? html`<button type="button" class="main" data-take>I'll take this renewal</button>` : html`<p>Nobody has taken this renewal yet.</p>`
      : html`<p><b>${now.owner}</b> ${now.ownerId === work.me ? "(you)" : ""} ${work.canWork ? "" : `· ${now.status ?? "just started"}`}</p>
        ${work.canWork ? work.statuses.map((s) => html`<button type="button" data-status="${s}" aria-pressed="${s === now.status ? "true" : "false"}">${s}</button>`) : ""}`;
}

$("hold").addEventListener("click", (e) => {
  const button = e.target.closest("button");
  const { work } = renewals;
  if (button) work.set(c.account_id, "take" in button.dataset ? { ownerId: work.me, status: work.statuses[0] } : { status: button.dataset.status });
});
$("note").addEventListener("input", () => $("note").classList.add("changed"));
const keepNote = async () => {
  if (await renewals.work.set(c.account_id, { note: $("note").firstElementChild.value.trim() || null })) $("note").classList.remove("changed");
};
$("note").lastElementChild.addEventListener("click", keepNote);
$("note").firstElementChild.addEventListener("keydown", (e) => e.key === "Enter" && keepNote());

// The year: the bar nearest the pointer, and the arrow keys along it.
const nearest = (e) => {
  const x = e.clientX - $("year").getBoundingClientRect().left;
  return rows.reduce((best, r, i) => (Math.abs(at[i] - x) < Math.abs(at[rows.indexOf(best)] - x) ? r : best), rows[0]);
};
$("year").addEventListener("click", (e) => rows.length && pick(nearest(e)));
$("year").addEventListener("pointermove", (e) => rows.length && tip(barTip(nearest(e)), e));
$("year").addEventListener("pointerleave", () => tip(null));
$("year").addEventListener("keydown", (e) => {
  const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (by) pick(rows[rows.indexOf(c) + by]);
});
$("moods").addEventListener("click", (e) => {
  const mood = e.target.closest("button")?.dataset.mood;
  if (!mood) return;
  only = only === mood ? null : mood;
  drawYear();
});

$("find").addEventListener("input", () => {
  const typed = $("find").value.trim().toLowerCase();
  const found = typed ? rows.filter((r) => r.name.toLowerCase().includes(typed)).slice(0, 7) : [];
  $("found").hidden = !typed;
  $("found").innerHTML = found.length ? html`${found.map((r) => html`<li><button type="button" data-id="${r.account_id}">${r.name}<span>${money(r.yearly)}</span></button></li>`)}` : html`<li>No yearly customer has that name.</li>`;
});
const go = (id) => {
  pick(rows.find((r) => String(r.account_id) === id));
  $("find").value = "";
  $("found").hidden = true;
};
$("found").addEventListener("click", (e) => e.target.closest("button") && go(e.target.closest("button").dataset.id));
$("find").addEventListener("keydown", (e) => {
  const first = $("found").querySelector("button");
  if (e.key === "Enter" && first) go(first.dataset.id);
  if (e.key === "Escape") $("found").hidden = true;
});

function tip(text, e) {
  $("tip").hidden = !text;
  if (!text) return;
  $("tip").textContent = text;
  $("tip").style.left = `${Math.min(e.clientX + 14, innerWidth - $("tip").offsetWidth - 10)}px`;
  $("tip").style.top = `${e.clientY + 16}px`;
}
$("story").addEventListener("pointermove", (e) => tip(e.target.closest("[data-tip]")?.dataset.tip, e));
$("story").addEventListener("pointerleave", () => tip(null));
opendash.onChange(() => pick(rows.find((r) => String(r.account_id) === String(opendash.record))));
new ResizeObserver(() => {
  if (!c) return;
  drawYear();
  seats($("seats"), c);
  if (events) story($("story"), c, events);
}).observe(document.body);
