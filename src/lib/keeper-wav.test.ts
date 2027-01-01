import { describe, expect, it } from 'vitest';
import {
  CHIME_SECONDS,
  chimeWav,
  KEEPER_SILENT_SECONDS,
  silentWav,
  WAV_RATE,
  wavBytes,
} from './keeper-wav';

/** The header a browser's decoder insists on before it will play a blob. */
function header(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (offset: number, length: number) =>
    String.fromCharCode(...bytes.slice(offset, offset + length));
  return {
    riff: text(0, 4),
    riffSize: view.getUint32(4, true),
    wave: text(8, 4),
    fmt: text(12, 4),
    channels: view.getUint16(22, true),
    rate: view.getUint32(24, true),
    byteRate: view.getUint32(28, true),
    blockAlign: view.getUint16(32, true),
    bits: view.getUint16(34, true),
    data: text(36, 4),
    dataSize: view.getUint32(40, true),
  };
}

function samples(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let offset = 44; offset < bytes.length; offset += 2) out.push(view.getInt16(offset, true));
  return out;
}

describe('wavBytes', () => {
  it('writes a mono 16-bit PCM header for the requested duration', () => {
    const bytes = wavBytes(2, () => 0);
    const frames = 2 * WAV_RATE;
    expect(bytes.length).toBe(44 + frames * 2);
    expect(header(bytes)).toMatchObject({
      riff: 'RIFF',
      riffSize: 36 + frames * 2,
      wave: 'WAVE',
      fmt: 'fmt ',
      channels: 1,
      rate: WAV_RATE,
      byteRate: WAV_RATE * 2,
      blockAlign: 2,
      bits: 16,
      data: 'data',
      dataSize: frames * 2,
    });
  });

  it('clamps a loud sample instead of wrapping it', () => {
    expect(Math.max(...samples(wavBytes(0.01, () => 4)))).toBe(32_767);
    expect(Math.min(...samples(wavBytes(0.01, () => -4)))).toBe(-32_767);
  });

  it('writes silence as silence', () => {
    expect(samples(wavBytes(0.01, () => 0)).every((s) => s === 0)).toBe(true);
  });

  it('accepts a zero-length request without a broken header', () => {
    expect(wavBytes(0, () => 0).length).toBe(44);
  });
});

describe('silentWav', () => {
  it('is inaudible — the keeper must not be heard, only "playing"', () => {
    const bytes = silentWav(0.5);
    // 0.0002 peak → at most ~7 in 16-bit; a real tone would be thousands.
    expect(samples(bytes).every((sample) => Math.abs(sample) <= 8)).toBe(true);
  });

  it('defaults to the keeper length', () => {
    expect(silentWav().length).toBe(44 + KEEPER_SILENT_SECONDS * WAV_RATE * 2);
  });
});

describe('chimeWav', () => {
  it('is the ring, at a length the element can loop', () => {
    expect(chimeWav().length).toBe(44 + CHIME_SECONDS * WAV_RATE * 2);
  });

  it('is AUDIBLE — the opposite of the silence it replaces', () => {
    // The whole point: this buffer is what the guest hears after the screen locks,
    // so a quiet-by-mistake file (the failure that is invisible in a test run) has
    // to fail here instead.
    const peak = Math.max(...samples(chimeWav()).map(Math.abs));
    expect(peak).toBeGreaterThan(32_767 * 0.3);
  });

  it('starts and ends in silence, so the loop does not click', () => {
    const s = samples(chimeWav());
    expect(Math.abs(s[0])).toBeLessThan(50);
    expect(Math.abs(s[s.length - 1])).toBeLessThan(50);
  });

  it('carries the two pager tones, not a single flat one', () => {
    // 1567.98 Hz and 1174.66 Hz, each three times: both must be present.
    const s = samples(chimeWav());
    const energy = (from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i += 1) sum += s[i] * s[i];
      return sum;
    };
    const first = energy(Math.floor(0.03 * WAV_RATE), Math.floor(0.12 * WAV_RATE));
    const second = energy(Math.floor(0.18 * WAV_RATE), Math.floor(0.27 * WAV_RATE));
    const quiet = energy(Math.floor(1.35 * WAV_RATE), Math.floor(CHIME_SECONDS * WAV_RATE) - 1);
    expect(first).toBeGreaterThan(1e5);
    expect(second).toBeGreaterThan(1e5);
    expect(quiet).toBe(0); // after the last tone the buffer is silent
  });
});
