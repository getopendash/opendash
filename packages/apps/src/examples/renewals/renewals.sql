with day as (select max(created_at)::date as today from support.tickets),
rate as (select distinct on (currency) currency, rate_to_usd from billing.fx_rates, day where rate_date <= day.today order by currency, rate_date desc),
sub as (
  select s.id, s.account_id, s.currency, s.seats, s.discount_pct, s.started_at, p.name as plan, p.per_seat,
    s.amount_cents / 100.0 * (1 - s.discount_pct / 100.0) * coalesce(r.rate_to_usd, 1) as yearly,
    coalesce((select max(i.period_end)::date from billing.invoices i where i.subscription_id = s.id), (s.started_at + interval '1 year')::date) as renews_on
  from public.subscriptions s join public.plans p on p.id = s.plan_id left join rate r on r.currency = s.currency
  where s.status = 'active' and s.billing_interval = 'year'
),
people as (
  select u.account_id, count(*) as people, count(*) filter (where u.last_seen_at >= day.today - 30) as seen_30, max(u.last_seen_at)::date as last_seen
  from public.users u, day group by u.account_id
),
asked as (
  select t.account_id, count(*) as tickets, count(*) filter (where t.status in ('open', 'pending')) as open_tickets,
    max(day.today - t.created_at::date) filter (where t.status in ('open', 'pending')) as oldest_open_days,
    round(avg(t.csat), 1) as rating, count(t.csat) as ratings
  from support.tickets t, day group by t.account_id
),
paid as (
  select i.account_id, count(*) filter (where p.status = 'failed') as failed_payments, count(distinct i.id) filter (where i.status <> 'paid') as unpaid_invoices
  from billing.invoices i left join billing.payments p on p.invoice_id = i.id group by i.account_id
)
select a.id as account_id, a.name, a.industry, a.country, a.employee_band, a.created_at::date as customer_since,
  sub.plan, sub.per_seat, sub.seats, round(sub.yearly, 0) as yearly, sub.discount_pct, sub.currency, sub.renews_on, sub.renews_on - day.today as days_left,
  coalesce(people.people, 0) as people, coalesce(people.seen_30, 0) as seen_30, people.last_seen, day.today - people.last_seen as quiet_days,
  coalesce(asked.tickets, 0) as tickets, coalesce(asked.open_tickets, 0) as open_tickets, asked.oldest_open_days, asked.rating, coalesce(asked.ratings, 0) as ratings,
  coalesce(paid.failed_payments, 0) as failed_payments, coalesce(paid.unpaid_invoices, 0) as unpaid_invoices, day.today
from public.accounts a join sub on sub.account_id = a.id cross join day
left join people on people.account_id = a.id left join asked on asked.account_id = a.id left join paid on paid.account_id = a.id
where not a.is_test
