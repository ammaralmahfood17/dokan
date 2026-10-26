#!/usr/bin/env node
/**
 * Median-of-N Lighthouse baseline, with the spread printed next to it.
 *
 * Why this exists: on 2026-10-26 the same build measured 2661 / 2685 / 2701 / 3003 /
 * 3226 / 3487 ms for LCP on `/` across CI runs an hour apart. A single run is not a
 * measurement, and a threshold that ignores the spread is a coin flip. This prints
 * median, min, max and ±%, so a 300 ms "win" on a 900 ms spread is never mistaken
 * for progress.
 *
 *   PERF_RUNS=5 node scripts/perf-baseline.mjs
 *   PERF_ROUTES=/login,/estikana/menu/table-1 node scripts/perf-baseline.mjs
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const BASE = process.env.PERF_BASE ?? 'https://dokanstore.xyz';
const ROUTES = (process.env.PERF_ROUTES ?? '/,/login,/estikana/menu/table-1').split(',');
const RUNS = Number(process.env.PERF_RUNS ?? 3);

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const out = {};
for (const route of ROUTES) {
  const fcp = [];
  const lcp = [];
  const js = [];
  for (let i = 0; i < RUNS; i++) {
    const file = `/tmp/perf-${route.replace(/\W/g, '_')}-${i}.json`;
    const run = spawnSync(
      'npx',
      [
        'lighthouse',
        `${BASE}${route}`,
        '--quiet',
        '--chrome-flags=--headless=new',
        '--only-categories=performance',
        '--form-factor=mobile',
        '--screenEmulation.mobile=true',
        '--throttling.cpuSlowdownMultiplier=4',
        '--output=json',
        `--output-path=${file}`,
      ],
      { encoding: 'utf8' },
    );
    if (run.status !== 0) {
      console.error(run.stderr || run.stdout);
      process.exit(1);
    }
    const { audits } = JSON.parse(readFileSync(file, 'utf8'));
    fcp.push(audits['first-contentful-paint'].numericValue);
    lcp.push(audits['largest-contentful-paint'].numericValue);
    js.push(
      audits['network-requests'].details.items
        .filter((r) => r.resourceType === 'Script')
        .reduce((n, r) => n + (r.transferSize ?? 0), 0),
    );
  }
  out[route] = {
    fcp: Math.round(median(fcp)),
    lcp: Math.round(median(lcp)),
    lcpMin: Math.round(Math.min(...lcp)),
    lcpMax: Math.round(Math.max(...lcp)),
    spreadPct: Math.round(((Math.max(...lcp) - Math.min(...lcp)) / median(lcp)) * 100),
    jsKB: Math.round(median(js) / 1024),
  };
  const r = out[route];
  console.log(
    `${route.padEnd(30)} FCP ${String(r.fcp).padStart(5)}  LCP ${String(r.lcp).padStart(5)}` +
      `  (${r.lcpMin}-${r.lcpMax}, ±${r.spreadPct}%)  JS ${r.jsKB}KB`,
  );
}

mkdirSync('perf', { recursive: true });
writeFileSync(
  'perf/baseline.json',
  `${JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), runs: RUNS, routes: out }, null, 2)}\n`,
);
console.log('\nwrote perf/baseline.json');
