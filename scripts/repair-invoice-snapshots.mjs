#!/usr/bin/env node
/**
 * Repair the historical invoice snapshots (wave 6, 2026-12-30).
 *
 * WHAT IS WRONG IN THEM: invoices issued before the 2026-12-30 fix
 * (`20261230120000_collect_tender_first_and_amount_paid.sql`) were snapshotted
 * while `amount_paid` was still 0 (781 of 1095 rows) and before the tender row
 * existed (payment_methods NULL on 1095/1095). The document is frozen at issue,
 * so the live fix does not touch it.
 *
 * WHAT THIS DOES: rewrites ONLY `totals.amount_paid` and `totals.payment_methods`
 * of each affected invoice — from the order's `amount_paid` and the
 * `order_payments` ledger (falling back to `orders.payment_method` when no ledger
 * row exists), then recomputes `hash = sha256(payload::text)` in Postgres so the
 * hash matches the same JSON the database would serialise. Lines, seller, buyer,
 * number and issued_at are untouched.
 *
 *   node scripts/repair-invoice-snapshots.mjs            # dry-run (default)
 *   node scripts/repair-invoice-snapshots.mjs --apply    # writes, after a backup
 *
 * --apply writes a backup of every changed row (old payload + old hash) to
 * `.hermes-scratch/invoice-snapshots-backup-<ts>.json` before committing.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (existsSync('.env.local')) {
    const line = readFileSync('.env.local', 'utf8')
      .split('\n')
      .find((l) => l.startsWith('DATABASE_URL='));
    if (line) return line.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

const url = process.env.DATABASE_URL || databaseUrl();
if (!url) {
  console.error('DATABASE_URL is not set (and .env.local has no DATABASE_URL)');
  process.exit(2);
}

const APPLY = process.argv.includes('--apply');

function psql(sql) {
  return execFileSync('psql', ['-w', url, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t', '-c', sql], {
    encoding: 'utf8',
    // The backup query returns 1095 full payloads in one JSON array (~10 MB).
    maxBuffer: 256 * 1024 * 1024,
  }).trim();
}

/** One statement that names what the desired snapshot is for every invoice. */
const DESIRED = `
  select i.id, i.number,
         (i.payload->'totals'->>'gross')::numeric as gross,
         (i.payload->'totals'->>'amount_paid')::numeric as old_paid,
         coalesce(o.amount_paid, 0) as new_paid,
         coalesce(i.payload->'totals'->>'payment_methods', '') as old_methods,
         coalesce(m.methods, o.payment_method, '') as new_methods
    from public.invoices i
    join public.orders o on o.id = i.order_id
    left join (
      select order_id, string_agg(distinct method, '/' order by method) as methods
        from public.order_payments
       where not is_change
       group by order_id
    ) m on m.order_id = i.order_id
   where i.kind = 'invoice'
`;

const CANDIDATES = `
  with d as (${DESIRED})
  select id, number, gross, old_paid, new_paid, old_methods, new_methods
    from d
   where old_paid is distinct from new_paid or old_methods is distinct from new_methods
   order by number
`;

const rows = psql(CANDIDATES)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [id, number, gross, old_paid, new_paid, old_methods, new_methods] = line.split('\t');
    return { id, number, gross, old_paid, new_paid, old_methods, new_methods };
  });

const paidFix = rows.filter((r) => Number(r.old_paid) !== Number(r.new_paid)).length;
const methodFix = rows.filter((r) => r.old_methods !== r.new_methods).length;
const noMethod = rows.filter((r) => !r.new_methods).length;

console.log(`Invoices to repair: ${rows.length} (amount_paid: ${paidFix}, payment_methods: ${methodFix})`);
if (noMethod) console.log(`  of which still have no known method: ${noMethod}`);
for (const r of rows.slice(0, 10)) {
  console.log(`  ${r.number}  gross ${r.gross}  paid ${r.old_paid} → ${r.new_paid}  method ${r.old_methods || '∅'} → ${r.new_methods || '∅'}`);
}
if (rows.length > 10) console.log(`  … and ${rows.length - 10} more`);

if (!APPLY) {
  console.log('dry-run — nothing written. Re-run with --apply.');
  process.exit(0);
}
if (rows.length === 0) {
  console.log('nothing to apply');
  process.exit(0);
}

// The backup is the undo: invoice id, number, old payload and old hash.
mkdirSync('.hermes-scratch', { recursive: true });
const ids = rows.map((r) => `'${r.id}'`).join(',');
const backup = psql(`select json_agg(json_build_object('id', id, 'number', number, 'payload', payload, 'hash', hash)) from public.invoices where id in (${ids})`);
const backupPath = `.hermes-scratch/invoice-snapshots-backup-${Date.now()}.json`;
writeFileSync(backupPath, backup);
console.log(`backup: ${backupPath}`);

const SQL = `
  begin;
  with d as (${DESIRED}),
  patched as (
    select i.id,
           jsonb_set(
             jsonb_set(i.payload, '{totals,amount_paid}', to_jsonb(d.new_paid), true),
             '{totals,payment_methods}',
             case when d.new_methods = '' then 'null'::jsonb else to_jsonb(d.new_methods) end,
             true
           ) as new_payload
      from public.invoices i
      join d on d.id = i.id
  )
  update public.invoices i
     set payload = p.new_payload,
         hash = encode(extensions.digest(p.new_payload::text, 'sha256'), 'hex')
    from patched p
   where i.id = p.id
     and i.payload is distinct from p.new_payload;
  commit;
`;

execFileSync('psql', ['-w', url, '-v', 'ON_ERROR_STOP=1', '-q', '-c', SQL], { stdio: 'inherit' });

const left = Number(psql(`with d as (${DESIRED}) select count(*) from d where old_paid is distinct from new_paid or old_methods is distinct from new_methods`));
console.log(`applied. invoices still differing: ${left}`);
process.exit(left === 0 ? 0 : 1);
