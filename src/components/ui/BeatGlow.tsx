import { useEffect, useRef, useState } from 'react';
import type { Track } from '../../services/ytmusic';
import { tempoOf } from '../../services/beat';
import { musicAnalyser } from '../../services/eqWeb';
import { lowEnergy, liveBeat } from '../../services/beatCore';

/**
 * Colours that move with the music, behind Now Playing in Song mode (owner, 2026-12-05).
 *
 * Three soft lights in the song's colour and the theme's. Where Sahrae's own engine plays
 * the song (`live`), they answer the actual kick drum, read from the sound. Elsewhere (the
 * YouTube player cannot be heard from outside it) they pulse at the song's tempo, from
 * services/beat.ts: the right speed, though not lined up to each beat. A song with no
 * steady beat, or one not yet measured, gets a slow breath instead of a false rhythm.
 *
 * Transforms and opacity only, so the compositor does the work; still under reduced motion;
 * stopped when paused or hidden.
 */
export function BeatGlow({ track, playing, live, tint }: { track: Track | null; playing: boolean; live: boolean; tint?: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [bpm, setBpm] = useState(0);

  useEffect(() => {
    let on = true;
    setBpm(0);
    tempoOf(track).then((b) => { if (on) setBpm(b); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  useEffect(() => {
    const root = ref.current;
    if (!root || !playing) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const blobs = Array.from(root.children) as HTMLElement[];
    const reset = () => blobs.forEach((b) => { b.style.transform = ''; b.style.opacity = ''; });

    // The sound itself, where the engine is Sahrae's.
    const an = live ? musicAnalyser() : null;
    if (an) {
      const bins = new Uint8Array(an.frequencyBinCount);
      let avg = 0.2, pulse = 0, last = 0, raf = 0;
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (document.hidden) return;
        an.getByteFrequencyData(bins);
        const level = lowEnergy(bins, an.context.sampleRate, an.fftSize);
        const b = liveBeat(level, avg, now - last);
        avg = b.avg;
        if (b.hit) last = now;
        pulse = Math.max(pulse * 0.9, b.pulse, Math.min(1, level * 0.9));
        blobs[0].style.transform = `scale(${1 + pulse * 0.16})`;
        blobs[0].style.opacity = String(0.5 + pulse * 0.5);
        blobs[1].style.transform = `scale(${1 + pulse * 0.08})`;
        blobs[1].style.opacity = String(0.55 + pulse * 0.3);
      };
      raf = requestAnimationFrame(tick);
      return () => { cancelAnimationFrame(raf); reset(); };
    }

    // The tempo, where it is known; a slow breath where it is not.
    if (typeof blobs[0].animate !== 'function') return;
    const beat = bpm > 0 ? 60_000 / bpm : 0;
    const anims: Animation[] = [];
    if (beat) {
      // Every beat: a swell that falls away before the next.
      anims.push(blobs[0].animate([
        { transform: 'scale(1.14)', opacity: 1, easing: 'cubic-bezier(.2,.7,.3,1)' },
        { transform: 'scale(1)', opacity: 0.55, offset: 0.7 },
        { transform: 'scale(1)', opacity: 0.55 },
      ], { duration: beat, iterations: Infinity }));
      // Every second beat, the other light answers.
      anims.push(blobs[1].animate([
        { transform: 'scale(1)', opacity: 0.6 },
        { transform: 'scale(1.1)', opacity: 0.95, offset: 0.5, easing: 'cubic-bezier(.2,.7,.3,1)' },
        { transform: 'scale(1)', opacity: 0.6, offset: 0.85 },
        { transform: 'scale(1)', opacity: 0.6 },
      ], { duration: beat * 2, iterations: Infinity }));
    } else {
      anims.push(blobs[0].animate([{ transform: 'scale(1)', opacity: 0.6 }, { transform: 'scale(1.07)', opacity: 0.85 }, { transform: 'scale(1)', opacity: 0.6 }],
        { duration: 7000, iterations: Infinity, easing: 'ease-in-out' }));
      anims.push(blobs[1].animate([{ transform: 'scale(1.05)', opacity: 0.8 }, { transform: 'scale(1)', opacity: 0.6 }, { transform: 'scale(1.05)', opacity: 0.8 }],
        { duration: 9000, iterations: Infinity, easing: 'ease-in-out' }));
    }
    // A slow drift over four bars, so the room is never still.
    anims.push(blobs[2].animate([
      { transform: 'translate(0,0) scale(1)' },
      { transform: 'translate(-6%,4%) scale(1.08)' },
      { transform: 'translate(0,0) scale(1)' },
    ], { duration: beat ? beat * 16 : 14_000, iterations: Infinity, easing: 'ease-in-out' }));
    return () => { anims.forEach((a) => a.cancel()); };
  }, [bpm, live, playing]);

  const c1 = tint || track?.dominantColor || 'rgb(var(--acc-rgb))';
  const blob = 'absolute rounded-full will-change-transform';
  return (
    <div ref={ref} aria-hidden className="beat-glow absolute inset-0 overflow-hidden pointer-events-none" data-bpm={bpm || undefined}>
      <div className={blob} style={{ width: '95vmax', height: '95vmax', left: '-35vmax', top: '-40vmax', opacity: 0.6, background: `radial-gradient(closest-side, ${c1}, transparent)` }} />
      <div className={blob} style={{ width: '85vmax', height: '85vmax', right: '-35vmax', bottom: '-35vmax', opacity: 0.6, background: 'radial-gradient(closest-side, rgb(var(--acc2-rgb) / .55), transparent)' }} />
      <div className={blob} style={{ width: '70vmax', height: '70vmax', right: '-20vmax', top: '10vmax', opacity: 0.45, background: 'radial-gradient(closest-side, rgb(var(--acc-rgb) / .40), transparent)' }} />
    </div>
  );
}
