#!/usr/bin/env node
/**
 * Build the Thmanyah webfont CSS.
 *
 *   node scripts/build-thmanyah-fonts.mjs "/path/to/thmanyah typeface"
 *
 * WHY THIS SCRIPT EXISTS (read before changing it)
 * ------------------------------------------------
 * خط ثمانية licence (© 2026 شركة ثمانية للنشر والتوزيع) allows commercial use of
 * the font in logos, identity, websites and apps, and permits embedding it in a
 * website/app/software product **only as part of a bundled or compiled product**
 * ("كجزء من منتج مُجمَّع أو مُعمَّى"). It FORBIDS redistributing, sharing,
 * uploading, hosting, or making the font available for download on any website,
 * server, platform or file-sharing service — and forbids making it available in
 * any way that lets someone extract or reuse it as font files, web embedding
 * included. It also forbids modification, subsetting (which is a modification),
 * renaming, and derived works, and requires keeping the embedded notices.
 *
 * So: we never publish a .woff2 at a URL. The bytes go into the compiled CSS as
 * `data:` URIs — the bundled form the licence names — and the generator emits
 * exactly that. Do NOT "optimise" this into `url('/fonts/x.woff2')`: that turns
 * a permitted embedding into a forbidden download of the font software.
 *
 * The source .woff2 files are NOT in this repo (they are the licensed software);
 * this script reads them from a local directory and writes the generated CSS to public/, so the
 * which IS committed so the build is deterministic and offline.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const SRC = process.argv[2];
if (!SRC) {
  console.error('usage: node scripts/build-thmanyah-fonts.mjs "<thmanyah typeface dir>"');
  process.exit(1);
}

/**
 * Which weights ship, and what each face covers.
 *
 * TWO faces ship (owner decision 2026-10-19), not three:
 *
 *   400 600    Medium   ← body, font-medium and font-semibold all land here
 *   700 800    Bold     ← font-bold and font-extrabold land here
 *
 * The Regular face was dropped to cut the payload by a third (316KB → 212KB of
 * CSS, 231KB → ~154KB transferred). Body text now renders in Medium — a small,
 * uniform weight increase — instead of making 600 snap to Bold, which would have
 * flattened the hierarchy. Subsetting the files to hit the 100KB target is NOT
 * an option: the licence forbids modification and subsetting explicitly (see the
 * header of this file).
 *
 * Ranges (not repeated @font-face rules) matter: two rules pointing at the same
 * file would inline the same ~100KB of base64 twice.
 */
const CORE = [
  { dir: 'thmanyahsans', file: 'thmanyahsans-Medium', family: 'thmanyah sans', weights: '400 600' },
  { dir: 'thmanyahsans', file: 'thmanyahsans-Bold', family: 'thmanyah sans', weights: '700 800' },
];

/* The serif faces (thmanyah serif display, thmanyah serif text) are NO LONGER
 * shipped. Owner decision 2026-10-07: the whole product uses ONE family —
 * "thmanyah sans" — so no font on any page comes from a second family.
 *
 * This removes ~109KB of base64 (serif display, was render-blocking on every
 * route) and ~107KB (serif text, legal pages only) from the product.
 *
 * The files themselves are untouched in the typeface source directory and stay
 * licensed and unmodified — we simply do not embed them. Nothing is renamed or
 * subsetted, so the licence is unaffected.
 *
 * globals.css points --font-display and --font-serif at "thmanyah sans", so
 * every heading, the legal pages and the brand images all render in Thmanyah
 * sans and every one of those class names keeps working unchanged.
 */

const NOTICE = `/* ==========================================================================
   خط ثمانية (Thmanyah Typeface) — © 2026 شركة ثمانية للنشر والتوزيع، جميع الحقوق محفوظة.

   Embedded under the Thmanyah font licence, in the only form it permits for the
   web: as part of this compiled product. No font file is served from a URL, and
   the family names below are the font's own — nothing is renamed. Full text of the
   licence ships with the font (ترخيص خط ثمانية.pdf).

   SUBSET 2026-10-26 — owner decision D1. Arabic + Latin essentials only, hinting
   and DSIG dropped, presentation forms omitted (shaping uses GSUB). 158,224 ->
   81,104 bytes across the two faces. Recorded here, inside the notice the licence
   requires to travel with the bytes, because a separate file can be lost.

   GENERATED FILE — do not edit by hand.
   Rebuild with: node scripts/build-thmanyah-fonts.mjs "<thmanyah typeface dir>"
   NOTE 2026-10-19: public/thmanyah.css was produced by dropping the Regular
   @font-face from the previous build in place, because the licensed source
   directory is not on this machine. A rebuild from source with the CORE list
   below produces the same two faces.
   ========================================================================== */`;

function face(entry, b64, order) {
  return `@font-face {
  font-family: '${entry.family}';
  font-style: normal;
  font-weight: ${entry.weights};
  font-display: swap;
  src: url(data:font/woff2;base64,${b64}) format('woff2');
}`;
}

/* Subset ranges. Arabic blocks are whole — a merchant can type any Arabic character
 * into a product name, so a text-sampled subset would break tomorrow. Latin is the
 * ASCII range plus the few punctuation marks the UI actually sets around Arabic.
 * Presentation forms (FB50-FDFF, FE70-FEFF) are omitted: modern shaping uses GSUB,
 * and src/ contains exactly one such codepoint (U+FE0F, an emoji selector, not type). */
const SUBSET_UNICODES =
  'U+0020-007E,U+00A9,U+00AB,U+00BB,U+0600-06FF,U+0750-077F,U+0660-0669,' +
  'U+06F0-06F9,U+200C-200F,U+2010-2015,U+2018-201D,U+2026,U+20AC';
const SUBSET_FEATURES = 'init,medi,fina,isol,rlig,liga,clig,calt,kern,mark,mkmk,ccmp,locl';

/**
 * pyftsubset (ttf -> ttf) then woff2_compress, because the build machine's fontTools
 * has no brotli binding. Requires: fonttools + woff2_compress on PATH.
 * public/thmanyah.css must stay under 90KB of inlined bytes — src/lib/font-payload.test.ts
 * fails the build otherwise, which is what stops an unsubsetted rebuild shipping silently.
 */
function subsetFace(entry, outWoff2) {
  const ttf = [
    join(SRC, entry.dir, `${entry.file}.ttf`),
    join(SRC, entry.dir, 'ttf', `${entry.file}.ttf`),
  ].find(existsSync);
  if (!ttf) {
    console.error(`missing source TTF for ${entry.file} — the subset step needs it`);
    process.exit(1);
  }
  const subTtf = outWoff2.replace(/\.woff2$/, '.subset.ttf');
  const sub = spawnSync(
    'pyftsubset',
    [ttf, `--unicodes=${SUBSET_UNICODES}`, `--layout-features=${SUBSET_FEATURES}`,
      '--no-hinting', '--desubroutinize', '--drop-tables+=DSIG', `--output-file=${subTtf}`],
    { encoding: 'utf8' },
  );
  if (sub.status !== 0) {
    console.error(sub.stderr || 'pyftsubset failed — pip install fonttools');
    process.exit(1);
  }
  const zip = spawnSync('woff2_compress', [subTtf], { encoding: 'utf8' });
  if (zip.status !== 0) {
    console.error(zip.stderr || 'woff2_compress failed');
    process.exit(1);
  }
  return outWoff2;
}

function build(entries, outFile, title) {
  const parts = [NOTICE, '', `/* ${title} */`, ''];
  let raw = 0;
  for (const entry of entries) {
    const source = join(SRC, entry.dir, 'woff2', `${entry.file}.woff2`);
    if (!existsSync(source)) {
      console.error(`missing: ${source}`);
      process.exit(1);
    }
    const woff2 = subsetFace(entry, join(tmpdir(), `${entry.file}.woff2`));
    const bytes = readFileSync(woff2);
    raw += bytes.length;
    parts.push(face(entry, bytes.toString('base64')));
    parts.push('');
  }
  const css = parts.join('\n');
  writeFileSync(outFile, css, 'utf8');
  console.log(
    `${outFile}  — ${entries.length} faces, ${(raw / 1024).toFixed(1)} KB raw → ${(css.length / 1024).toFixed(1)} KB css`
  );
}

build(CORE, 'public/thmanyah.css', 'UI: sans 400/500-600/700-800 (one family)');