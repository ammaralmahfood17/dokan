import { describe, expect, it } from 'vitest';
import { MAX_JSON_BODY_BYTES, readCappedText } from './body-cap';

/** A body with no Content-Length: exactly what an attacker sends. */
function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

describe('readCappedText()', () => {
  it('returns a body that fits', async () => {
    const bytes = new TextEncoder().encode('{"ok":true}');
    await expect(readCappedText(streamOf([bytes]))).resolves.toBe('{"ok":true}');
  });

  it('refuses a body over the cap even when Content-Length is absent', async () => {
    const big = new Uint8Array(MAX_JSON_BODY_BYTES + 1).fill(0x20);
    await expect(readCappedText(streamOf([big]))).resolves.toBeNull();
  });

  it('counts bytes, not characters, across chunks', async () => {
    // 40,000 × "ك" (2 bytes each = 80 KB) would pass a character-count cap.
    const chunk = new TextEncoder().encode('ك'.repeat(40_000));
    await expect(readCappedText(streamOf([chunk]))).resolves.toBeNull();
  });

  it('decodes a multi-byte character split across two chunks', async () => {
    const full = new TextEncoder().encode('{"name":"كرك"}');
    const cut = 10; // inside the Arabic run, mid-character for some inputs
    await expect(
      readCappedText(streamOf([full.slice(0, cut), full.slice(cut)]))
    ).resolves.toBe('{"name":"كرك"}');
  });

  it('treats a missing body as empty', async () => {
    await expect(readCappedText(null)).resolves.toBe('');
  });
});
