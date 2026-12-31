'use client';

// FIX-C-002: Kitchen audio engine — extracted from kitchen-client.tsx.
// Singleton AudioContext + WAV preload → oscillator fallback → queue;
// attachAudioResumeOnInteraction unlocks iOS audio after first gesture.
//
// The context and the decoded chime live at MODULE scope, not in the hook: a
// SPA trip through the dashboard (orders → kitchen) remounts the screen, and a
// per-mount context came back suspended — so «تفعيل الصوت» re-appeared on every
// visit even though the cook had already unlocked audio in this document. One
// context per document is also what the browser's autoplay rule is about: it
// stays unlocked for as long as the document does. Only a full reload starts
// suspended again (a new document), and there the first tap anywhere resumes it
// (attachAudioResumeOnInteraction) or the mount-time resume() succeeds when the
// browser's media engagement already allows it.
import { useCallback, useEffect, useRef, useState } from 'react';

let sharedCtx: AudioContext | null = null;
let sharedBuf: AudioBuffer | null = null;
let sharedLoading = false;
const sharedQueue: (() => void)[] = [];

function getSharedCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  // FIX-A-001: typed cast بدل as any
  const AudioCtx =
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ??
    (typeof AudioContext !== 'undefined' ? AudioContext : undefined);
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  return sharedCtx;
}

export function useKitchenAudio() {
  // Browsers keep a freshly created AudioContext suspended until a real user
  // gesture. Until it is running, every chime is silent — so the board has to
  // be able to SEE that state and ask for the tap that unlocks it (audit
  // 2026-10-22: the first order after a screen reboot was silent).
  const [audioReady, setAudioReady] = useState(false);
  // Holds the latest playChime — lets the chime queue call it without the
  // callback self-referencing its own const (TDZ lint).
  const playChimeRef = useRef<() => void>(() => {});

  const markReady = useCallback(() => setAudioReady(true), []);

  const ensureAudioReady = useCallback((): boolean => {
    const ctx = getSharedCtx();
    if (!ctx) return false;
    if (ctx.state === 'running') {
      markReady();
      return true;
    }
    ctx
      .resume()
      .then(() => markReady())
      .catch(() => {});
    return false;
  }, [markReady]);

  // Mount: a context unlocked on an earlier screen of THIS document is already
  // running → no banner. After a full reload it starts suspended; try to resume
  // straight away (allowed when the browser trusts the origin) and follow the
  // state so the banner leaves the moment the first tap unlocks it.
  useEffect(() => {
    const ctx = getSharedCtx();
    if (!ctx) return;
    const onState = () => {
      if (ctx.state === 'running') setAudioReady(true);
    };
    ctx.addEventListener('statechange', onState);
    // Already running (an earlier screen of this document unlocked it): say so on
    // the next tick — after hydration, so the server HTML never disagrees.
    const t = window.setTimeout(onState, 0);
    if (ctx.state !== 'running') void ctx.resume().then(onState).catch(() => {});
    return () => {
      window.clearTimeout(t);
      ctx.removeEventListener('statechange', onState);
    };
  }, []);

  const playFallbackChime = useCallback((ctx: AudioContext) => {
    const master = ctx.createGain();
    // Light chime, matching public/sounds/notification.wav: two soft bell notes
    // (A5 → D6) instead of the old three-tone 660/880/1100 alarm. Lower master
    // gain so a busy kitchen is not startled on every ticket.
    master.gain.value = 0.09;
    master.connect(ctx.destination);

    const notes = [880, 1174.66];
    const startTime = ctx.currentTime + 0.02;

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const at = startTime + i * 0.13;
      noteGain.gain.setValueAtTime(0, at);
      noteGain.gain.linearRampToValueAtTime(1, at + 0.008);
      noteGain.gain.exponentialRampToValueAtTime(0.001, at + 0.42);
      osc.connect(noteGain);
      noteGain.connect(master);
      osc.start(at);
      osc.stop(at + 0.45);
    });
  }, []);

  const preloadChime = useCallback(() => {
    if (sharedBuf || sharedLoading) return;
    sharedLoading = true;
    const ctx = getSharedCtx();
    if (!ctx) {
      sharedLoading = false;
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/sounds/notification.wav', true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      ctx
        .decodeAudioData(xhr.response)
        .then((buf) => {
          sharedBuf = buf;
          sharedLoading = false;
          // Flush queue
          const q = sharedQueue.slice();
          sharedQueue.length = 0;
          q.forEach((fn) => fn());
        })
        .catch(() => {
          sharedLoading = false;
          sharedQueue.length = 0;
        });
    };
    xhr.onerror = () => {
      sharedLoading = false;
      sharedQueue.length = 0;
    };
    xhr.send();
  }, []);

  const playChime = useCallback(() => {
    try {
      const ctx = getSharedCtx();
      if (!ctx) return;

      if (ctx.state === 'suspended') {
        ctx
          .resume()
          .then(() => markReady())
          .catch(() => {});
      } else {
        markReady();
      }

      // If we have the decoded buffer, play it
      if (sharedBuf) {
        const source = ctx.createBufferSource();
        source.buffer = sharedBuf;
        const gain = ctx.createGain();
        gain.gain.value = 0.6;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start();
        return;
      }

      // If still loading, queue for retry — via playChimeRef to avoid
      // self-referencing the const inside its own initializer (TDZ lint).
      if (sharedLoading) {
        sharedQueue.push(() => playChimeRef.current());
        return;
      }

      // Start preloading for next time
      preloadChime();

      // Fallback: 3-tone restaurant chime
      playFallbackChime(ctx);
    } catch {
      // ignore
    }
  }, [markReady, preloadChime, playFallbackChime]);

  // Keep the ref pointing at the latest playChime so queued retries (pushed
  // while the .wav was still loading) always invoke the current closure.
  useEffect(() => {
    playChimeRef.current = playChime;
  });

  const attachAudioResumeOnInteraction = useCallback(() => {
    const handler = () => {
      const ctx = getSharedCtx();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx
          .resume()
          .then(() => markReady())
          .catch(() => {});
      } else if (ctx.state === 'running') {
        markReady();
      }
    };
    document.addEventListener('click', handler);
    document.addEventListener('touchstart', handler);
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('click', handler);
      document.removeEventListener('touchstart', handler);
      document.removeEventListener('keydown', handler);
    };
  }, [markReady]);

  return { playChime, ensureAudioReady, preloadChime, attachAudioResumeOnInteraction, audioReady };
}
