/**
 * The keeper — what makes «يناديك حتى والتلفون مقفول» true on an iPhone that
 * never installed anything.
 *
 * WHY THIS FILE EXISTS. iOS delivers Web Push only to a home-screen install, so
 * on a Safari tab `permissionPlan` correctly refuses to ask and the guest had no
 * channel at all (production measured 117 ready orders with zero customer
 * subscriptions). The workaround is older than the problem: a page that keeps an
 * `<audio>` element playing — looped, near-silent — is treated as a media player,
 * so Safari keeps the tab running after the screen locks. The tab keeps polling
 * and, when the order turns ready, the SAME element switches to the ring sound.
 * `navigator.mediaSession` puts the order number on the lock screen so the phone
 * reads like a pager instead of a mystery chime.
 *
 * RULES THIS FILE DOES NOT BEND (each one was a bug somewhere else):
 * - `start()` must run inside the guest's own tap. A bare `play()` is refused by
 *   Safari's autoplay policy and the keeper silently never exists.
 * - The element is never recreated to ring: swapping `src` keeps the audio
 *   session (and the lock-screen widget) alive across the transition.
 * - Every decision (which channel, when the poll is late, when to stop ringing)
 *   lives in `src/lib/order-pager.ts` and is unit tested there. This file only
 *   talks to the browser API.
 */

import {
  KEEPER_RETRY_MS,
  RING_MAX_MS,
  keeperRingDue,
  pagerMediaText,
  shouldStopRinging,
  type PagerPhase,
} from './order-pager';
import { chimeWav, silentWav } from './keeper-wav';

export type Keeper = {
  /** Idempotent; call it from the guest's tap, never from an effect. */
  start: () => void;
  /** Refresh the lock-screen text when the state or the order number moves. */
  updateMedia: (phase: PagerPhase, orderNumber: number | null) => void;
  /** Switch the same element to the ring, and keep it ringing until claimed. */
  ring: (phase: PagerPhase, orderNumber: number | null) => void;
  stop: () => void;
  isOn: () => boolean;
  /**
   * The guest touched the page: if the ring is armed and silent, fire it now.
   * Safe to call from any pointerdown and when the keeper is off — the call is
   * a no-op when there is nothing to re-arm.
   */
  rearm: () => void;
  /** «I heard you»: stop the ring, keep the page and the poll alive. */
  silence: () => void;
};

/**
 * The ring is generated in the page, not fetched — see `chimeWav`. It is built
 * once, at `start()`, so the ring itself never waits on the network: the moment
 * that matters happens with the screen locked.
 */
const RING_RETRY_MS = 1_500;

/**
 * Every action the lock screen can offer. They are all swallowed: pressing
 * «pause» on a locked phone must not be how the guest misses his call, and the
 * seek/track buttons make the widget look like a podcast.
 */
const MEDIA_ACTIONS = [
  'pause',
  'stop',
  'seekbackward',
  'seekforward',
  'seekto',
  'previoustrack',
  'nexttrack',
] as const satisfies readonly MediaSessionAction[];

const keeperKey = (orderId: string) => `dokan-keeper:${orderId}`;

/** The guest tapped «شغّل البيجر» for this order — remembered across reloads. */
export function rememberKeeper(orderId: string): void {
  try {
    localStorage.setItem(keeperKey(orderId), '1');
  } catch {
    // private mode: the keeper works for this visit, it just is not remembered
  }
}

export function keeperWanted(orderId: string | null): boolean {
  if (!orderId) return false;
  try {
    return localStorage.getItem(keeperKey(orderId)) === '1';
  } catch {
    return false;
  }
}

const dismissKey = (orderId: string) => `dokan-keeper-dismissed:${orderId}`;

/**
 * «لاحقاً» belongs to THIS order only. The keeper cannot start without a touch
 * and dies with the page, so a dismissal kept forever (the old global prompt
 * key) left a repeat customer with no pager and no way to ask for one.
 */
export function dismissKeeperOrder(orderId: string | null): void {
  if (!orderId) return;
  try {
    localStorage.setItem(dismissKey(orderId), '1');
  } catch {
    // private mode: the ask returns on the next order, which is the safe side
  }
}

export function keeperDismissed(orderId: string | null): boolean {
  if (!orderId) return false;
  try {
    return localStorage.getItem(dismissKey(orderId)) === '1';
  } catch {
    return false;
  }
}

export function createKeeper(opts: {
  storeName: string;
  /** A real URL. iOS draws an empty black square for a `blob:` artwork. */
  logoUrl?: string | null;
  /** The audio came back: the order may have moved while it was gone. */
  onResume?: () => void;
}): Keeper | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;

  let audio: HTMLAudioElement | null = null;
  let mode: '' | 'silent' | 'ring' = '';
  let silentUrl = '';
  let ringUrl = '';
  let retryTimer: ReturnType<typeof setInterval> | null = null;
  /** The ring is armed but not heard yet — the duty loop below keeps asking. */
  let armed = false;
  let dutyTimer: ReturnType<typeof setInterval> | null = null;
  let ceilingTimer: ReturnType<typeof setTimeout> | null = null;
  let ringStartedAt = 0;
  let lastPhase: PagerPhase | null = null;
  let lastNumber: number | null = null;

  /** Screen wake lock: on a platform that keeps the screen on, spend the request. */
  let wakeLockSentinel: WakeLockSentinel | null = null;

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
          // Something else released it (the page went to background for a while,
          // or the OS reclaimed it). The keeper itself keeps the page alive; this
          // is a courtesy for platforms that can use it.
          if (mode !== '') void requestWakeLock();
        });
      }
    } catch {
      // Not supported here — the plan never counts on a wake lock.
    }
  }

  function releaseWakeLock() {
    if (wakeLockSentinel) {
      try {
        void wakeLockSentinel.release();
      } catch {
        // already gone
      }
      wakeLockSentinel = null;
    }
  }

  const mediaSession = () =>
    typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null;

  const isOn = () => mode !== '' && audio !== null && !audio.paused;

  function applyMedia() {
    const session = mediaSession();
    if (!session) return;
    try {
      const text = pagerMediaText(lastPhase ?? 'waiting', lastNumber, opts.storeName);
      session.metadata = new MediaMetadata({
        title: text.title,
        artist: text.artist,
        album: text.album,
        artwork: opts.logoUrl ? [{ src: opts.logoUrl, sizes: '512x512' }] : [],
      });
      session.playbackState = 'playing';
    } catch {
      // Private browsing hides the widget; the ring still comes from the element.
    }
  }

  function claimMedia() {
    const session = mediaSession();
    if (!session) return;
    for (const action of MEDIA_ACTIONS) {
      try {
        session.setActionHandler(
          action,
          action === 'pause' || action === 'stop'
            ? () => {
                // The guest stopped it deliberately — the ring is over, the page stays alive.
                if (armed && mode === 'ring') backToSilent();
              }
            : () => {
                if (audio && audio.paused) void audio.play().catch(() => {});
                applyMedia();
                opts.onResume?.();
              }
        );
      } catch {
        // An action this platform does not know about — nothing to claim.
      }
    }
  }

  function releaseMedia() {
    const session = mediaSession();
    if (!session) return;
    try {
      session.metadata = null;
      session.playbackState = 'none';
    } catch {
      // nothing to release
    }
    for (const action of MEDIA_ACTIONS) {
      try {
        session.setActionHandler(action, null);
      } catch {
        // nothing to release
      }
    }
  }

  /** The ring is over (claimed, or the ceiling): keep the page alive, drop the noise. */
  function backToSilent() {
    if (!audio || mode !== 'ring') return;
    mode = 'silent';
    audio.src = silentUrl;
    void audio.play().catch(() => {});
    applyMedia();
  }

  /**
   * iOS routes a page's audio through the ringer switch: with the phone on
   * silent the pager is mute, and a muted pager is a complaint. Safari 17+
   * exposes `navigator.audioSession`; `'playback'` puts the element on the
   * media route (the one the lock-screen widget is already on), which ignores
   * the switch.
   */
  function honourSilentSwitch() {
    try {
      const nav = navigator as Navigator & { audioSession?: { type?: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch {
      // a browser without the API: nothing to switch
    }
  }

  function start() {
    if (audio) return;
    honourSilentSwitch();
    try {
      silentUrl = URL.createObjectURL(new Blob([silentWav()], { type: 'audio/wav' }));
      ringUrl = URL.createObjectURL(new Blob([chimeWav()], { type: 'audio/wav' }));
      const element = new Audio();
      element.loop = true;
      element.setAttribute('playsinline', '');
      element.hidden = true;
      element.src = silentUrl;

      element.addEventListener('playing', () => {
        if (retryTimer) {
          clearInterval(retryTimer);
          retryTimer = null;
        }
        if (mode === 'silent') opts.onResume?.();
        applyMedia();
      });

      element.addEventListener('pause', () => {
        if (!mode || !audio || retryTimer) return;
        // Another app took the audio session (a video, a call). iOS hands it back
        // when that ends; ask again, quietly, until it does.
        retryTimer = setInterval(() => {
          if (audio && audio.paused) void audio.play().catch(() => {});
        }, KEEPER_RETRY_MS);
      });

      document.body.appendChild(element);
      audio = element;
      mode = 'silent';
      claimMedia();
      applyMedia();
      void element.play().catch(() => {
        // Refused: the tap was not the guest's, or autoplay is blocked entirely.
        mode = '';
        audio = null;
        element.remove();
      });

      void requestWakeLock();

      // Why a loop of its own: the ring is ARMED from the poll (a fetch callback)
      // and this interval — plain, short, and proven to keep ticking on a locked
      // iPhone (the same technique the probe measured: 15 beacons, screen off) —
      // is what actually starts it. An effect that React schedules is the link
      // that can be late exactly when it matters.
      dutyTimer = setInterval(() => {
        if (!audio || mode === '') return;
        if (!armed) return;
        if (keeperRingDue({ armed, mode, paused: audio.paused })) fireRing();
        else armed = false; // already ringing
      }, RING_RETRY_MS);
    } catch {
      audio = null;
      mode = '';
    }
  }

  /** Swap the SAME element onto the ring buffer and start it. */
  function fireRing() {
    if (!audio || mode === '') return;
    if (mode !== 'ring') {
      mode = 'ring';
      audio.src = ringUrl;
    }
    void audio
      .play()
      .then(() => {
        armed = false;
      })
      .catch(() => {
        // Still armed: the duty loop asks again in a moment.
      });
  }

  function updateMedia(phase: PagerPhase, orderNumber: number | null) {
    lastPhase = phase;
    lastNumber = orderNumber;
    applyMedia();
  }

  /**
   * Arm the ring. The state is written here (so the lock screen names the order
   * even if the sound is late), the sound follows from the duty loop.
   */
  function ring(phase: PagerPhase, orderNumber: number | null) {
    lastPhase = phase;
    lastNumber = orderNumber;
    applyMedia();
    if (!audio || mode === '') return;
    honourSilentSwitch();
    armed = true;
    fireRing();
    ringStartedAt = Date.now();
    if (ceilingTimer) clearTimeout(ceilingTimer);
    ceilingTimer = setTimeout(() => {
      ceilingTimer = null;
      if (shouldStopRinging({ elapsedMs: Date.now() - ringStartedAt, claimed: false, maxMs: RING_MAX_MS })) {
        backToSilent();
      }
    }, RING_MAX_MS);
  }

  function stop() {
    if (retryTimer) clearInterval(retryTimer);
    if (dutyTimer) clearInterval(dutyTimer);
    if (ceilingTimer) clearTimeout(ceilingTimer);
    retryTimer = null;
    dutyTimer = null;
    ceilingTimer = null;
    armed = false;
    releaseWakeLock();
    if (audio) {
      try {
        audio.pause();
      } catch {
        // already gone
      }
      audio.removeAttribute('src');
      audio.load();
      audio.remove();
    }
    if (silentUrl) URL.revokeObjectURL(silentUrl);
    if (ringUrl) URL.revokeObjectURL(ringUrl);
    audio = null;
    mode = '';
    silentUrl = '';
    ringUrl = '';
    releaseMedia();
  }

  /** The guest touched: if the ring is armed it fires; when the element is already
   *  ringing this is a no-op — the one thing it cannot do is make matters worse. */
  function rearm() {
    if (!armed || !audio || mode === '') return;
    fireRing();
  }

  /** The guest says «I heard you»: drop the noise, keep the page and its poll alive. */
  function silence() {
    armed = false;
    if (ceilingTimer) {
      clearTimeout(ceilingTimer);
      ceilingTimer = null;
    }
    backToSilent();
  }

  return { start, updateMedia, ring, stop, isOn, rearm, silence };
}
