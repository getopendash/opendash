select 't' || t.id as id, t.account_id, 'ticket' as kind, t.created_at::date as at, t.solved_at::date as until, t.subject as label, t.status as state, t.priority as detail, t.csat as rating, null::numeric as amount
from support.tickets t
union all
select 'u' || u.id, u.account_id, 'person', u.created_at::date, u.last_seen_at::date, case u.role when 'admin' then 'An admin' else 'A member' end, 'joined', u.role, null, null
from public.users u
union all
select 'i' || i.id, i.account_id, 'invoice', i.issued_at::date, i.period_end::date, 'Invoice', i.status, i.currency, null, round(i.total_cents / 100.0, 0)
from billing.invoices i
