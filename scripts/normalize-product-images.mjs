#!/usr/bin/env node
/**
 * Normalize product images that predate the browser-side compressor.
 *
 * Why this exists: the uploader asked canvas for WebP and believed the answer, so a browser
 * that cannot encode WebP shipped a 1.4–1.8MB PNG named ".webp". Those files are what the
 * Next image optimizer had to decode — and decoding them is what pushed the 512 MB Render
 * instance into oomKilled (2026-12-28 14:06Z), which Render then reported as a failed health
 * check. Fixing the uploader only protects new uploads; this rewrites the existing bucket.
 *
 *   node scripts/normalize-product-images.mjs           # dry run: report only
 *   node scripts/normalize-product-images.mjs --apply   # download, resize, overwrite in place
 *
 * Originals are copied to ~/dokan-image-originals/<path> before anything is overwritten, and
 * a path is only rewritten when the new bytes are meaningfully smaller.
 */
import { createClient } from '@supabase/supabase-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import sharp from 'sharp';

try {
  process.loadEnvFile('.env.local');
} catch {
  // CI or a shell that already exports the two variables below.
}

const BUCKET = 'product-images';
const MAX_EDGE = 1024;
const TARGET_BYTES = 300 * 1024;
const APPLY = process.argv.includes('--apply');
const BACKUP = join(homedir(), 'dokan-image-originals');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
  process.exit(1);
}
const supabase = createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false } });

async function listAll(prefix = '') {
  const out = [];
  const folders = [prefix];
  while (folders.length) {
    const current = folders.shift();
    let offset = 0;
    for (;;) {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .list(current, { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw error;
      for (const entry of data) {
        const path = current ? `${current}/${entry.name}` : entry.name;
        // Folders come back with no metadata; objects carry size + mimetype.
        if (entry.id === null || entry.metadata === null) folders.push(path);
        else out.push({ path, size: entry.metadata.size ?? 0, mimetype: entry.metadata.mimetype });
      }
      if (data.length < 100) break;
      offset += 100;
    }
  }
  return out;
}

const kb = (bytes) => `${(bytes / 1024).toFixed(0)}KB`;
const objects = await listAll();
let before = 0;
let after = 0;
const report = [];

for (const object of objects) {
  before += object.size;
  after += object.size;

  const { data: blob, error: downloadError } = await supabase.storage.from(BUCKET).download(object.path);
  if (downloadError || !blob) {
    report.push({ path: object.path, action: 'skipped', reason: `download: ${downloadError?.message}` });
    continue;
  }
  const buffer = Buffer.from(await blob.arrayBuffer());
  const meta = await sharp(buffer).metadata();
  const oversized =
    meta.format !== 'webp' || (meta.width ?? 0) > MAX_EDGE || (meta.height ?? 0) > MAX_EDGE || object.size > TARGET_BYTES;
  if (!oversized) {
    report.push({ path: object.path, action: 'ok', width: meta.width, height: meta.height, format: meta.format });
    continue;
  }

  const resized = await sharp(buffer)
    .rotate() // honour EXIF orientation before the metadata is thrown away
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  if (resized.length >= object.size * 0.9) {
    report.push({ path: object.path, action: 'kept', reason: `${kb(object.size)} -> ${kb(resized.length)} is not a win` });
    continue;
  }

  if (!APPLY) {
    report.push({ path: object.path, action: 'would-rewrite', from: kb(object.size), to: kb(resized.length) });
    after -= object.size - resized.length;
    continue;
  }

  const backupPath = join(BACKUP, object.path);
  await mkdir(dirname(backupPath), { recursive: true });
  await writeFile(backupPath, buffer);

  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(object.path, resized, {
    upsert: true,
    contentType: 'image/webp',
    cacheControl: '2592000',
  });
  if (uploadError) {
    report.push({ path: object.path, action: 'failed', reason: uploadError.message });
    continue;
  }
  after -= object.size - resized.length;
  report.push({ path: object.path, action: 'rewritten', from: kb(object.size), to: kb(resized.length) });
}

for (const row of report) {
  const detail = row.reason ?? (row.from ? `${row.from} -> ${row.to}` : `${row.width}x${row.height} ${row.format}`);
  console.log(`${row.action.padEnd(13)} ${detail.padEnd(26)} ${row.path}`);
}
console.log(
  `\n${APPLY ? 'rewritten' : 'dry run'} — ${objects.length} objects, ${kb(before)} -> ${kb(after)} (${(
    (1 - after / Math.max(before, 1)) * 100
  ).toFixed(0)}% smaller)`
);
if (APPLY) console.log(`originals: ${BACKUP}`);
await writeFile('/tmp/product-images-report.json', JSON.stringify(report, null, 2));
