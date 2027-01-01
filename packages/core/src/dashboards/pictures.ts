import { sql, type TenantTx } from "@opendash/db";

/**
 * The pictures of a draft a run was to look at, and its asking to see it, gone: they show a person's data, and nothing
 * but that run reads them. They're the run's that asked to see the page (`look`), or else the one's that saved it. Given
 * a run, its own, as it ends; given none, those whose run is gone (its person was erased).
 */
export async function forgetPictures(tx: TenantTx, orgId: string, runId?: string) {
  const run = sql`coalesce(f.render_check->'look'->>'run', f.undo->>'runId')`;
  await tx.execute(sql`
    update app.dashboard_draft f set render_check = f.render_check - 'pictures' - 'look'
    where f.org_id = ${orgId} and f.render_check ?| array['pictures', 'look']
      and ${runId ? sql`${run} = ${runId}` : sql`not exists (select 1 from app.run r where r.org_id = f.org_id and r.id = ${run}::uuid)`}`);
}
