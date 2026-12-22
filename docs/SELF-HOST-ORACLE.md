# Dokan on a VPS (Oracle Cloud Always Free → Coolify)

Goal: run Dokan on our own box, in a region near Bahrain, for $0 (Always Free) or ~$9
(Hostinger India), and stop depending on Vercel's Hobby CPU ceiling.

## Why Oracle Always Free first

| | Oracle Always Free | Hostinger KVM2 (India) |
|---|---|---|
| Cost | $0 forever | $8.99/mo (renews $14.99) |
| Shape | 2 OCPU ARM + 12 GB RAM, 200 GB disk | 2 vCPU + 8 GB, 100 GB NVMe |
| Egress | 10 TB/month | 8 TB/month |
| Regions | **Jeddah, Riyadh, Dubai, Abu Dhabi** | Mumbai, EU, US, Asia |
| Catch | signup verification, ARM capacity can be scarce, idle instances may be reclaimed | paid, renewal price doubles |

Either way the app image is the same; only the box changes.

## Step 1 — create the instance (browser, ~10 min)

1. Sign up at oracle.com/cloud/free. **Choose the home region carefully** — Always Free
   resources must live in it and it cannot be changed later. Pick **Saudi Arabia West (Jeddah)**
   or **UAE East (Dubai)**.
2. Compute → Instances → Create instance:
   - Image: **Ubuntu 24.04** (aarch64) — the Arm build of the Dockerfile is what runs here.
   - Shape: **VM.Standard.A1.Flex**, set **2 OCPU / 12 GB**. That is exactly the Always Free
     monthly allowance (1,500 OCPU-hours + 9,000 GB-hours) when it runs 24/7.
   - Boot volume: raise it (up to 200 GB total block storage is free); the default 47 GB fills.
   - Add your SSH public key (paste `~/.ssh/id_ed25519.pub`, or create a new pair).
   - Assign a public IPv4 address.
3. **Open the ports — this is the #1 gotcha.** The VCN Security List (and/or the instance NSG)
   blocks everything except SSH. Add ingress rules for:
   - TCP **22** (SSH) — usually already there
   - TCP **80** (HTTP) — needed for the ACME challenge
   - TCP **443** (HTTPS)
4. Second gotcha: Oracle's Ubuntu images ship their own `iptables` rules that survive reboots.
   If 80/443 still time out after the Security List change, on the box run:
   ```bash
   sudo iptables -I INPUT 5 -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 5 -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save     # so the rule survives a reboot
   ```

## Step 2 — Coolify on the box

```bash
ssh ubuntu@<public-ip>
sudo -i
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
```

Coolify needs 2 cores / 2 GB minimum — the Ampere shape has plenty. Then open
`http://<public-ip>:8000`, create the root account, and point a hostname (e.g.
`coolify.dokanstore.xyz`) at the box for the panel itself.

Recommended extra:

```bash
# 4 GB swap: `npm ci` plus a Next build spikes memory above what 12 GB should ever hide
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Step 3 — deploy Dokan

The repo ships what the box needs:

- `Dockerfile` — multi-stage, `output: 'standalone'`, runs as non-root, has a `/api/health`
  healthcheck. Arch-agnostic: builds on amd64 and on the Ampere arm64 shape.
- `scripts/selfhost/build-and-test.sh` — builds and smoke-tests the image locally (podman, no
  daemon): platform, health, `/`, `/login`, a demo menu.

In Coolify: **+ New Resource → Public/Private Repository → GitHub → `ammaralmahfood17/dokan`**,
branch `master`, build pack **Dockerfile**, port **3000**, then add the environment variables
from `~/.hermes` / Vercel production (Supabase URL + anon + service role, `DATABASE_URL`,
`HEALTH_TOKEN`, `TELEGRAM_*`, `VAPID_*`, `SENTRY_*`, `SIGNUP_ENABLED`, `REQUIRE_TABLE_TOKEN`,
`ORDERS_TOKEN_TELEMETRY`, `NEXT_PUBLIC_*`) and set:

```
NEXT_PUBLIC_SITE_URL=https://dokanstore.xyz
```

`NEXT_PUBLIC_*` are inlined at **build** time — change one and Coolify must rebuild, not just
restart.

Then add the domain `dokanstore.xyz` in Coolify (Traefik issues the certificate) and finally
point DNS at the box.

## Step 4 — DNS, and keeping the failover

Two options:

- **Move the zone to Cloudflare** (free, and recommended): change the nameservers at Name.com to
  Cloudflare's, then keep `dokanstore.xyz` proxied → the Oracle IP. Failover between the VPS and
  the Netlify standby becomes one record edit, effective in seconds, instead of waiting out
  Vercel's 300s TTL.
- **Keep Vercel DNS**: swap the apex ALIAS value to the box's IP
  (`scripts/failover/netlify_failover.py` shows the exact call shape).

The Netlify standby (`dokanstore-live`) stays configured either way — it is the cheap insurance.

## Known trade-offs

- The database is Supabase in **AWS Mumbai (`ap-south-1`)**, so a Jeddah/Dubai box pays ~50–70 ms
  per database round trip. A Mumbai box pays single-digit ms. If Dokan feels slow, that is the
  single knob: move the app closer to `ap-south-1`.
- Oracle can reclaim genuinely idle Always Free instances; a live store keeps it busy.
- One box is one point of failure: keep the standby, keep the daily backup, keep Sentry alerts.
