/**
 * The keeper's silent audio, generated instead of shipped.
 *
 * WHY: an `<audio>` element looping a near-silent WAV is what keeps a Safari tab
 * running after an iPhone locks — that is the whole mechanism behind «يناديك
 * حتى والتلفون مقفول» on a phone that never installed anything. Generating the
 * buffer in code keeps a new binary out of `public/`, which keeps the service
 * worker's cache list and the store's payload untouched.
 *
 * Pure on purpose: `vitest` runs with `environment: 'node'`, so the header and
 * the amplitude ceiling are asserted here rather than in a browser.
 */

export const WAV_RATE = 22_050;
export const KEEPER_SILENT_SECONDS = 3;

/** About -90 dBFS: inaudible on a phone speaker, yet unmistakably "playing" to iOS. */
const SILENT_AMPLITUDE = 0.0002;

/**
 * A mono 16-bit PCM WAV. `sample` takes seconds and returns -1..1; anything
 * louder is clamped rather than wrapped, because a wrapped sample is a click.
 */
export function wavBytes(
  seconds: number,
  sample: (t: number) => number,
  rate = WAV_RATE
): Uint8Array<ArrayBuffer> {
  const frames = Math.max(0, Math.floor(rate * seconds));
  const out = new Uint8Array(new ArrayBuffer(44 + frames * 2));
  const view = new DataView(out.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) out[offset + i] = text.charCodeAt(i);
  };

  ascii(0, 'RIFF');
  view.setUint32(4, 36 + frames * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, frames * 2, true);

  for (let i = 0; i < frames; i += 1) {
    const value = Math.max(-1, Math.min(1, sample(i / rate)));
    view.setInt16(44 + i * 2, Math.round(value * 32_767), true);
  }

  return out;
}

/** The looping keeper: white noise at a level nobody can hear. */
export function silentWav(seconds = KEEPER_SILENT_SECONDS, rate = WAV_RATE): Uint8Array<ArrayBuffer> {
  return wavBytes(seconds, () => (Math.random() - 0.5) * SILENT_AMPLITUDE, rate);
}

/* ---------------------------------------------------------------- the ring */

export const CHIME_SECONDS = 2;

/** Two soft tones, three times: the pager chime. */
const CHIME: readonly (readonly [number, number])[] = [
  [0, 1567.98],
  [0.15, 1174.66],
  [0.42, 1567.98],
  [0.57, 1174.66],
  [0.84, 1567.98],
  [0.99, 1174.66],
];

/**
 * The ring, generated in the page instead of fetched.
 *
 * WHY NOT `/sounds/notification.wav`: the ring fires while the phone is LOCKED,
 * and swapping a playing element's `src` to a file that first has to come over
 * the network is the one step of the whole mechanism that a hidden page may
 * refuse — the silent loop keeps running (proven on a locked iPad: 15 beacons
 * with the audio alive) while the ring never starts, which is exactly what a
 * guest reported after the ready flip. A buffer already in memory has nothing to
 * load, and it is what the vendor's shipped pager does for both sounds.
 */
export function chimeWav(rate = WAV_RATE): Uint8Array<ArrayBuffer> {
  return wavBytes(
    CHIME_SECONDS,
    (t) => {
      let v = 0;
      for (const [delay, freq] of CHIME) {
        const x = t - delay;
        if (x < 0 || x > 0.34) continue;
        const env = Math.min(1, x / 0.006) * Math.exp(-x * 9); // a soft click that fades fast
        v +=
          env *
          (0.7 * Math.sin(2 * Math.PI * freq * x) +
            0.18 * Math.sin(2 * Math.PI * 2 * freq * x) +
            0.06 * Math.sin(2 * Math.PI * 3 * freq * x));
      }
      return Math.max(-1, Math.min(1, v * 0.75));
    },
    rate
  );
}
