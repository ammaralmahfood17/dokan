#!/usr/bin/env python3
"""Failover Netlify pour dokanstore.xyz — flip Vercel DNS to Netlify in < 60s.

Usage:
    python3 scripts/failover/netlify_failover.py status
    python3 scripts/failover/netlify_failover.py switch [--dry-run]
    python3 scripts/failover/netlify_failover.py revert [--dry-run]

Config (scripts/failover/failover.env, gitignored):
    NETLIFY_HOST=<site>.netlify.app
    NETLIFY_TOKEN=<personal access token>   (only needed for 'standby' setup)
    NETLIFY_SITE_ID=<site id>
    NETLIFY_IP=75.2.60.5                    (Netlify apex load balancer)

Nothing touches production DNS unless the standby passes the health gate.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CFG = Path(ROOT) / "scripts" / "failover" / "failover.env"
STATE = Path(ROOT) / ".failover-state.json"
DOMAIN = os.environ.get("DOMAIN", "dokanstore.xyz")
VERCEL_AUTH = Path.home() / ".local/share/com.vercel.cli/auth.json"
TEAM_ID = "team_rq2ubtAre0Ui80dhbjRy6Cmr"
TTL = 60


def load_cfg() -> None:
    if not CFG.exists():
        return
    for line in CFG.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def log(msg: str) -> None:
    print(f"{time.strftime('%H:%M:%SZ', time.gmtime())}  {msg}", flush=True)


def vercel_api(method: str, path: str, body: dict | None = None):
    token = json.loads(VERCEL_AUTH.read_text())["token"]
    url = f"https://api.vercel.com{path}{'&' if '?' in path else '?'}teamId={TEAM_ID}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        url, data=data, method=method,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw.strip() else {})
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]


def records() -> list[dict]:
    st, body = vercel_api("GET", f"/v4/domains/{DOMAIN}/records?limit=100")
    if st != 200:
        raise SystemExit(f"cannot list DNS records: {st} {body}")
    return body.get("records", [])


def current_records() -> list[dict]:
    return records()


def apex(recs: list[dict]) -> list[dict]:
    return [r for r in recs if r["name"] in ("", "@") and r["type"] in ("ALIAS", "A", "CNAME")]


def wildcard(recs: list[dict]) -> list[dict]:
    return [r for r in recs if r["name"] == "*" and r["type"] in ("ALIAS", "A", "CNAME")]


def public_answer(name: str, rtype: str) -> str:
    try:
        with urllib.request.urlopen(
            f"https://dns.google/resolve?name={name}&type={rtype}", timeout=15
        ) as r:
            d = json.loads(r.read())
        return " ".join(sorted({a["data"] for a in d.get("Answer", [])})) or "<none>"
    except Exception as e:  # noqa: BLE001
        return f"<doh error: {e}>"


def standby_health(host: str) -> tuple[bool, str]:
    try:
        req = urllib.request.Request(f"https://{host}", headers={"User-Agent": "dokan-failover/1"})
        with urllib.request.urlopen(req, timeout=20) as r:
            body = r.read(200_000).decode("utf-8", "ignore")
            ok = r.status == 200 and "دكان" in body
            return ok, f"HTTP {r.status}, {len(body)} bytes, arabic={'دكان' in body}"
    except Exception as e:  # noqa: BLE001
        return False, f"unreachable: {e}"


def cmd_status() -> None:
    nl = os.environ.get("NETLIFY_HOST", "")
    print(f"domain: {DOMAIN}")
    print(f"apex answers: {apex_recs_desc()}")
    if nl:
        ok, msg = check_host(nl)
        print(f"standby {nl}: {'OK' if ok else 'BROKEN'} — {msg}")
    else:
        print("standby: NETLIFY_HOST not configured yet")
    print(f"public A now: {public_answer(DOMAIN, 'A')}")


def apex_recs_desc() -> str:
    try:
        return "; ".join(f"{r['type']} {r.get('value')}" for r in apex(records()))
    except SystemExit as e:
        return str(e)


def check_host(host: str):
    return standby_health(host)


def cmd_switch(dry: bool) -> None:
    nl = os.environ.get("NETLIFY_HOST", "")
    nl_ip = os.environ.get("NETLIFY_IP", "75.2.60.5")
    if not nl:
        raise SystemExit("NETLIFY_HOST missing in scripts/failover/failover.env")

    t0 = time.time()
    ok, msg = standby_health(nl)
    log(f"standby gate: {'PASS' if ok else 'FAIL'} — {msg}")
    if not ok:
        raise SystemExit("ABORT: standby is not healthy, production DNS untouched")

    STATE.write_text(json.dumps(records(), indent=1))
    log(f"snapshot saved: {STATE.name}")

    # Vercel refuses a type change on an existing record ("Changing the type of record is not
    # allowed"), so the flip is a VALUE swap: the apex ALIAS keeps pointing at a hostname, it just
    # points at Netlify's edge instead of Vercel's. Verified: SNI for the apex works on Netlify.
    aps, wild = apex(records()), wildcard(records())
    for r in aps:
        log(f"apex {r['type']} {r.get('value')} -> {nl} (dry={dry})")
        if not dry:
            st, body = vercel_api("PATCH", f"/v1/domains/records/{r['id']}",
                                  {"value": nl, "ttl": TTL})
            if st != 200:
                raise SystemExit(f"apex patch failed: {st} {body}")
    for r in wild:
        log(f"wildcard {r['type']} {r.get('value')} -> {nl} (dry={dry})")
        if not dry:
            st, body = vercel_api("PATCH", f"/v1/domains/records/{r['id']}",
                                  {"value": nl, "ttl": TTL})
            if st != 200:
                raise SystemExit(f"wildcard patch failed: {st} {body}")

    old_a = set(public_answer(DOMAIN, "A").split())
    for _ in range(40):
        if not set(public_answer(DOMAIN, "A").split()) <= old_a:
            break
        time.sleep(3)
    log(f"public A after flip: {public_answer(DOMAIN, 'A')}")
    log(f"DONE in {time.time() - t0:.1f}s — rollback: netlify_failover.py revert")


def cmd_revert(dry: bool) -> None:
    if not STATE.exists():
        raise SystemExit(f"no snapshot at {STATE}")
    snap = json.loads(STATE.read_text())
    want = [r for r in snap if r["name"] in ("", "@", "*") and r["type"] in ("ALIAS", "A", "CNAME")]
    # Vercel sometimes replaces the row when the value changes, so match (name, type), not id.
    live = {}
    for r in current_records():
        if r["type"] in ("ALIAS", "A", "CNAME"):
            live.setdefault((r["name"], r["type"]), r)
    for target in want:
        r = live.get((target["name"], target["type"]))
        if r is None:
            log(f"no live record for {target['type']} {target['name']!r}, skipping")
            continue
        if r.get("value") == target.get("value"):
            log(f"{target['type']} {target['name']!r} already {target.get('value')}")
            continue
        log(f"restore {target['name']!r} {target['type']} -> {target.get('value')} (dry={dry})")
        if not dry:
            st, body = vercel_api("PATCH", f"/v1/domains/records/{r['id']}",
                                  {"value": target.get("value"), "ttl": target.get("ttl", TTL)})
            if st != 200:
                raise SystemExit(f"revert failed: {st} {body}")
    log(f"public A after revert: {public_answer(DOMAIN, 'A')}")


def main() -> None:
    load_cfg()
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    dry = "--dry-run" in sys.argv
    if cmd == "status":
        cmd_status()
    elif cmd == "switch":
        cmd_switch(dry)
    elif cmd == "revert":
        cmd_revert(dry)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
