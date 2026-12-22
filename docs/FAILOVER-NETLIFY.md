# Failover runbook — Vercel → Netlify (doklanstore.xyz)

Goal: if Vercel (or its project) stops serving, flip `dokanstore.xyz` to the Netlify
standby with **one command**, no rebuild at the moment of failure.

## Pieces

| Piece | Where | Notes |
|---|---|---|
| Standby app | Netlify site (`NETLIFY_HOST`) | Pre-built + pre-deployed, env vars set once |
| DNS control | Vercel DNS via API | `scripts/failover/netlify_failover.py` (token read from `~/.local/share/com.vercel.cli/auth.json`) |
| TLS | `~/.acme.sh/dokanstore.xyz_ecc/` (LE, apex + www, valid → 2027-03-22) | Uploaded to Netlify so no cert gap at cutover |
| Config | `scripts/failover/failover.env` (gitignored) | `NETLIFY_HOST`, `NETLIFY_IP=75.2.60.5`, `DOMAIN` |

## During an incident (measured: switch 4.8s, revert 2.1s)

```bash
cd ~/dokan
python3 scripts/failover/netlify_failover.py status   # gate: Netlify health + current DNS
python3 scripts/failover/netlify_failover.py switch   # health-gated flip, aborts if standby is down
```

The flip is a **value swap on the two ALIAS records** (apex + `*`) → `dokanstore-live.netlify.app`.
Vercel refuses a *type* change on an existing record (`not_allowed: Changing the type of record is
not allowed`), so never try ALIAS→A. A snapshot goes to `.failover-state.json` before the first
write; `revert` matches records by (name, type) because Vercel can replace the row id.

Rollback:

```bash
python3 scripts/failover/netlify_failover.py revert
```

## Reality of propagation (measured)

- Vercel's anycast answers carry a **300s TTL** we do not control; Netlify's carry ~120s.
- So the API action is ~5s, but resolvers that already cached the old answer keep Vercel for up
  to ~5 minutes. There is no DNS trick around this while the zone lives at Vercel DNS.
- Truly instant cutover needs the zone on Cloudflare (NS change at Name.com) with a proxied
  origin — then the switch is one record edit behind a 0-TTL edge.

## Standby facts (verified)

| Check | Value |
|---|---|
| Site | `dokanstore-live` (`204a139a-0d09-41ac-a59d-552d1690d369`) |
| Environment | 21 vars incl. `NEXT_PUBLIC_SITE_URL=https://dokanstore.xyz` (was `http://localhost:3000` — fixed) |
| TLS | custom cert for `dokanstore.xyz` + `www`, expires 2027-03-22 |
| Health | `/api/health` → `status: ok`, Supabase reachable |
| Latency | ~0.6–0.9s TTFB vs Vercel's ~0.25–0.44s |

## Keeping the standby warm

After every production release:

```bash
cd ~/dokan && NETLIFY_TOKEN=... npx netlify-cli@latest deploy --build --prod --site "$NETLIFY_SITE_ID"
```

(or wire the same command into CI). Never rely on a standby that has not been deployed in
the last release.

## What differs from Vercel

- No Vercel Analytics / Speed Insights (Sentry still works — it is SDK-based).
- No Vercel OIDC; code paths that read `VERCEL_OIDC_TOKEN` must tolerate its absence.
- ISR/cache: Netlify's Next runtime revalidates on demand; `revalidate` windows behave the same.
- `NEXT_PUBLIC_SITE_URL` stays `https://dokanstore.xyz` — the domain does not change at cutover,
  so QR links, push payloads and Supabase redirect URLs keep working untouched.
