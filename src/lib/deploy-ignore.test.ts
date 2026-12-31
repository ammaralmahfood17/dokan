import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `.vercelignore` is what stands between a `vercel deploy` run from a developer
 * machine and every secret that lives next to the code:
 *   - `.hermes-scratch/` held netlify.env (Supabase service key, DB URL, VAPID,
 *     Telegram, Sentry, health token) — 2026-12-31,
 *   - `.netlify/` is a stale build output with the same env baked into it.
 * `.gitignore` protects git, not the CLI upload; this pins the second list.
 */
const ignore = readFileSync(resolve(process.cwd(), '.vercelignore'), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

describe('.vercelignore', () => {
  it('keeps every secret-bearing path out of a CLI deploy', () => {
    for (const entry of ['.env*', '.hermes/', '.hermes-scratch/', '.netlify/']) {
      expect(ignore, `${entry} is missing from .vercelignore`).toContain(entry);
    }
  });
});
