/**
 * What is true about a person today, for the follow-up email rules
 * (drip-rules.ts). One query, by email, read at every door that starts
 * a series and by the daily sender before each email.
 */
import { sql } from 'drizzle-orm';
import { db } from './db/client';
import { factsFromRow, type DripFacts, type FactsRow } from './drip-rules';

export async function getDripFacts(email: string): Promise<DripFacts> {
  const e = (email || '').toLowerCase().trim();
  if (!e) return factsFromRow(null);
  const res = await db.execute(sql`
    select
      case when d.drip_pipeline is not null and d.drip_next_send is not null
           then d.drip_pipeline end as running,
      exists (select 1 from subscriptions b
               where b.donor_id = d.id and b.status in ('active', 'trialing')) as sub_active,
      exists (select 1 from subscriptions b
               where b.donor_id = d.id
                 and b.status in ('past_due', 'canceled', 'unpaid', 'incomplete_expired', 'paused')) as sub_ended,
      exists (select 1 from sponsorships s
               where lower(s.sponsor_email) = p.email and s.status = 'Active'
                 and coalesce(s.monthly_amount, 0) > 0) as spons_active,
      exists (select 1 from sponsorships s
               where lower(s.sponsor_email) = p.email and s.status = 'Cancelled') as spons_cancelled,
      exists (select 1 from fulfillments f where lower(f.buyer_email) = p.email) as has_order,
      exists (select 1 from sponsorships s
               where lower(s.sponsor_email) = p.email and s.claimed_shirt_number is not null
                 and s.status in ('Active', 'Holder')) as holds_number,
      exists (select 1 from audit_log a
               where a.table_name = 'donors' and a.record_id = d.id and a.actor_type = 'sponsor'
                 and a.changed_fields -> 'dripPipeline' ->> 'to' = 'shirt_nurture') as signin_asked,
      (select string_agg(distinct c.email_type, '|') from communications c
        where lower(c.recipient_email) = p.email and c.status = 'Sent'
          and c.email_type like 'Drip · %') as sent_types
    from (select ${e}::text as email) p
    left join donors d on lower(d.email) = p.email
    limit 1
  `);
  const rows = (Array.isArray(res) ? res : (res as { rows?: unknown[] }).rows ?? []) as FactsRow[];
  return factsFromRow(rows[0]);
}
