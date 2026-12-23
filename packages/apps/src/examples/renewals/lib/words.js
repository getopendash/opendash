const { html, format } = opendash;
export const money = (n) => format(n, "money");
export const day = (v) => format(v, "date");
export const many = (n, one, more = `${one}s`) => `${format(n)} ${n === 1 ? one : more}`;

/** How much a customer uses what they pay for: by who signed in over the last 30 days. */
export const moodOf = (c) => (!c.seen_30 ? "quiet" : c.seen_30 * 2 < c.people ? "fading" : "used");
export const MOODS = { quiet: "Nobody", fading: "Under half the team", used: "Half the team or more" };

/** The customer in three sentences, the way you'd tell a colleague. Their history comes a moment later: until it's in,
 * how much is open comes from their own row, never "none" because it isn't here yet. */
export function say(c, waiting) {
  const pays = c.per_seat
    ? html`They pay <b>${money(c.yearly)} a year</b> for <b>${many(c.seats, "seat")}</b>, and <b>${many(c.people, "person", "people")}</b> ${c.people === 1 ? "has" : "have"} an account.`
    : html`They pay <b>${money(c.yearly)} a year</b> for the whole team, and <b>${many(c.people, "person", "people")}</b> ${c.people === 1 ? "has" : "have"} an account.`;
  const here = c.seen_30
    ? html`<b>${c.seen_30 === c.people ? (c.people === 1 ? "They were" : "All of them were") : `${format(c.seen_30)} ${c.seen_30 === 1 ? "was" : "were"}`} here</b> in the last 30 days.`
    : html`Nobody has signed in <b>since ${day(c.last_seen)}</b>.`;
  const asks = c.open_tickets
    ? html`Their ticket ${waiting ? `“${waiting.label}” ` : ""}has waited <b>${many(c.oldest_open_days, "day")}</b>.`
    : c.tickets ? "No ticket of theirs is open." : "They've never written to support.";
  return html`${pays} ${here} ${asks}`;
}

/** What to do before they decide, the most money first: each from this customer's own numbers. */
export function next(c, waiting, unpaid) {
  const seat = c.yearly / c.seats;
  const empty = c.per_seat ? c.seats - c.people : 0;
  const all = [];
  if (!c.seen_30)
    all.push([c.yearly, money(c.yearly), "the whole renewal", "Call their admin before the invoice goes out", `Nobody has signed in for ${many(c.quiet_days, "day")}. Ask what changed, and who should have an account.`]);
  if (empty > 0 && empty >= c.seats * 0.3)
    all.push([seat * empty, money(seat * empty), "a year on empty seats", `Fill ${empty === 1 ? "the empty seat" : `the ${format(empty)} empty seats`}, or offer fewer`, `A seat costs them ${money(seat)} a year. A smaller renewal beats a cancelled one.`]);
  if (empty < 0)
    all.push([seat * -empty, money(seat * -empty), "a year more", `Offer ${many(-empty, "more seat")}`, `${many(c.people, "person", "people")} have an account on ${many(c.seats, "seat")}.`]);
  if (c.unpaid_invoices)
    all.push([unpaid?.amount ?? c.yearly, unpaid ? format(unpaid.amount) : many(c.unpaid_invoices, "invoice"), unpaid ? `${unpaid.detail} not paid` : "not paid", "Settle the open invoice first", `${unpaid ? `It was sent on ${day(unpaid.at)}. ` : ""}Nobody renews with a bill in dispute.`]);
  if (c.open_tickets)
    all.push([c.yearly / 10, many(c.oldest_open_days, "day"), "without an answer", waiting ? `Answer “${waiting.label}”` : "Answer their open ticket", waiting ? `${waiting.detail[0].toUpperCase()}${waiting.detail.slice(1)} priority, sent on ${day(waiting.at)}.` : ""]);
  if (c.ratings > 1 && c.rating <= 2.5)
    all.push([c.yearly / 20, format(c.rating), `of 5, over ${many(c.ratings, "rating")}`, "Ask what went wrong with support", "They rated the answers they got below the middle."]);
  if (c.discount_pct)
    all.push([(c.yearly * c.discount_pct) / 100, `${format(c.discount_pct)}%`, "off today", "Decide if the discount stays", `Without it they'd pay ${money(c.yearly / (1 - c.discount_pct / 100))} a year.`]);
  if (moodOf(c) === "fading")
    all.push([c.yearly / 15, format(c.people - c.seen_30), `of ${many(c.people, "person", "people")} not seen lately`, "Find out why the others stopped", `${format(c.seen_30)} still ${c.seen_30 === 1 ? "signs" : "sign"} in, and can tell you what changed.`]);
  if (moodOf(c) === "used")
    all.push([c.yearly / 40, format(c.seen_30), `of ${many(c.people, "person", "people")} signed in lately`, ...(c.days_left <= 120
      ? ["Send the renewal early", "They use it. Ask while it's going well."]
      : ["Ask who else should have an account", "The people who use it know who's missing."])]);
  if (c.days_left > 60)
    all.push([0, many(c.days_left, "day"), "to go", "Put a check-in in the calendar", `Two months before ${day(c.renews_on)} leaves time to fix what they bring up.`]);
  return all.sort((a, b) => b[0] - a[0]).slice(0, 3);
}
