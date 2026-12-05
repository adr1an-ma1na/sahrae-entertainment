import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useMusic } from '../hooks/useMusic';
import { CoverArt } from './ui/CoverArt';
import { BeatGlow } from './ui/BeatGlow';
import { tempoOf } from '../services/beat';
import { musicAnalyser } from '../services/eqWeb';
import { pulseAt } from '../services/beatCore';

const fmt = (s: number) => {
  if (!s || !isFinite(s)) return '0:00';
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${r < 10 ? '0' : ''}${r}`;
};

/**
 * A song's Video mode, full screen (owner, 2026-12-05): the music video edge to edge, or,
 * for a song with no video (one playing from a file), a visualiser around its cover. The
 * controls fade after a few seconds and come back at a touch, a mouse move or a key. Back,
 * by the arrow, the phone's Back, Escape or the remote, returns to Song mode exactly as it
 * was, as Spotify's does; it does not close the player.
 */
export default function SongVideoStage({ onBack, tint }: { onBack: () => void; tint?: string | null }) {
  const { current, isPlaying, position, duration, toggle, next, prev, seek, canShowVideo, songVideo, setVideoSlot, eqReachable } = useMusic();
  // The video when there is one; the visualiser while looking, and for a song with only its cover.
  const withVideo = canShowVideo && songVideo === 'video';
  const [shown, setShown] = useState(true);
  const timer = useRef<number>(0);
  const wake = useCallback(() => {
    setShown(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShown(false), 3500);
  }, []);
  useEffect(() => {
    wake();
    const on = () => wake();
    window.addEventListener('pointermove', on, { passive: true });
    window.addEventListener('pointerdown', on, { passive: true });
    window.addEventListener('keydown', on, true);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('pointermove', on);
      window.removeEventListener('pointerdown', on);
      window.removeEventListener('keydown', on, true);
    };
  }, [wake]);
  // Paused, the controls stay.
  const visible = shown || !isPlaying;

  if (!current) return null;
  // On body, around the YouTube player's own layer (z 121, outside the app's isolated root):
  // the backdrop under it, the controls over it. Inside the app both would sit under it.
  // A dark island (lux-stage), as the Now Playing sheet is, in every theme.
  return createPortal(
    <>
      <div aria-hidden className="lux-stage fixed inset-0 z-[120] bg-black animate-in fade-in duration-300">
        {withVideo
          ? <div ref={setVideoSlot} data-full="1" className="absolute inset-0" />
          : <Visualiser tint={tint} live={eqReachable} playing={isPlaying} />}
      </div>
      <div role="dialog" aria-label="Music video" data-tv-layer
        className={`lux-stage song-stage fixed inset-0 z-[122] flex flex-col justify-between transition-opacity duration-500 ${visible ? 'opacity-100' : 'opacity-0 cursor-none'}`}
        onClick={(e) => { if (e.target === e.currentTarget) wake(); }}>
        <div className={`flex items-center gap-3 px-4 md:px-8 pt-[calc(env(safe-area-inset-top)+1rem)] pb-16 bg-gradient-to-b from-black/75 to-transparent ${visible ? '' : 'pointer-events-none'}`}>
          <button onClick={onBack} data-tv-close data-tv-focusable tabIndex={0} aria-label="Back to the song"
            className="w-11 h-11 shrink-0 rounded-full glass-liquid flex items-center justify-center text-white">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div className="min-w-0">
            <p className="text-white font-bold text-lg md:text-2xl truncate">{current.title}</p>
            <p className="text-white/70 text-sm md:text-base truncate">{current.artist}</p>
          </div>
        </div>
        <div className={`px-4 md:px-8 pt-16 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] bg-gradient-to-t from-black/80 to-transparent ${visible ? '' : 'pointer-events-none'}`}>
          <div className="max-w-4xl mx-auto">
            <input type="range" min={0} max={duration || 0} value={position} step={1} onChange={(e) => seek(Number(e.target.value))} className="scrub w-full" aria-label="Seek" />
            <div className="flex justify-between text-[11px] text-white/70 tabular mt-1.5"><span>{fmt(position)}</span><span>{fmt(duration)}</span></div>
            <div className="flex items-center justify-center gap-8 mt-2">
              <button onClick={prev} tabIndex={0} data-tv-focusable className="w-12 h-12 flex items-center justify-center text-white" aria-label="Previous"><SkipBack className="w-7 h-7 fill-current" /></button>
              <button onClick={toggle} tabIndex={0} data-tv-focusable data-tv-autofocus className="lux-btn w-16 h-16" aria-label={isPlaying ? 'Pause' : 'Play'}>
                {isPlaying ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-1" />}
              </button>
              <button onClick={next} tabIndex={0} data-tv-focusable className="w-12 h-12 flex items-center justify-center text-white" aria-label="Next"><SkipForward className="w-7 h-7 fill-current" /></button>
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}

/**
 * For a song with no video: its cover, the moving colours, and a ring of bars round the
 * cover. The bars are the sound itself where Sahrae's engine plays it; elsewhere they
 * swell at the song's tempo, each with its own slow sway, so they never pretend to be a
 * spectrum they cannot hear.
 */
function Visualiser({ tint, live, playing }: { tint?: string | null; live: boolean; playing: boolean }) {
  const { current } = useMusic();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bpm, setBpm] = useState(0);
  useEffect(() => {
    let on = true;
    setBpm(0);
    tempoOf(current).then((b) => { if (on) setBpm(b); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  useEffect(() => {
    const cv = canvas.current;
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    const still = !playing || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const BARS = 72;
    const an = live ? musicAnalyser() : null;
    const bins = an ? new Uint8Array(an.frequencyBinCount) : null;
    const sway = Array.from({ length: BARS }, (_, i) => ({ f: 0.6 + ((i * 37) % 11) / 10, p: (i * 1.7) % (Math.PI * 2) }));
    const smooth = new Float32Array(BARS);
    const colour = tint || 'rgb(255,255,255)';
    let raf = 0;
    const t0 = performance.now();
    const draw = (now: number) => {
      // Drawn at no more than 720 px across: the ring is soft, and a TV's 4K canvas is not needed for it.
      const scale = Math.min(1, 720 / Math.max(1, cv.clientWidth));
      const w = Math.round(cv.clientWidth * scale), h = Math.round(cv.clientHeight * scale);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      g.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      const r = Math.min(w, h) * 0.27;
      const t = (now - t0) / 1000;
      if (an && bins) an.getByteFrequencyData(bins);
      const pulse = bpm > 0 ? pulseAt(t, bpm) : 0.35 + 0.15 * Math.sin(t * 0.9);
      g.lineCap = 'round';
      g.strokeStyle = colour;
      g.lineWidth = Math.max(2, r * 0.035);
      for (let i = 0; i < BARS; i++) {
        let v: number;
        if (bins) {
          // Low notes round the top, high round the bottom, mirrored left and right.
          const k = i < BARS / 2 ? i : BARS - 1 - i;
          v = bins[Math.min(bins.length - 1, Math.floor((k / (BARS / 2)) ** 1.6 * bins.length * 0.7))] / 255;
        } else {
          const s = sway[i];
          v = 0.18 + 0.32 * (0.5 + 0.5 * Math.sin(t * s.f * 2 + s.p)) * (0.55 + 0.45 * pulse) + 0.25 * pulse * (i % 3 === 0 ? 1 : 0.5);
        }
        smooth[i] = smooth[i] * 0.7 + v * 0.3;
        const len = r * (0.06 + smooth[i] * 0.42);
        const a = (i / BARS) * Math.PI * 2 - Math.PI / 2;
        const x0 = cx + Math.cos(a) * (r * 1.08), y0 = cy + Math.sin(a) * (r * 1.08);
        g.globalAlpha = 0.45 + smooth[i] * 0.55;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len); g.stroke();
      }
      g.globalAlpha = 1;
      if (!still && !document.hidden) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    const onVis = () => { if (!document.hidden && !still) { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); } };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
  }, [bpm, live, playing, tint]);

  if (!current) return null;
  return (
    <div className="absolute inset-0">
      {(current.artworkLarge || current.artwork) && (
        <img src={current.artworkLarge || current.artwork} alt="" className="np-bleed absolute inset-0 w-full h-full object-cover opacity-60" />
      )}
      <div className="absolute inset-0 bg-black/55" />
      <BeatGlow track={current} playing={playing} live={live} tint={tint} />
      <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <CoverArt imageUrl={current.artworkLarge || current.artwork} dominantColor={current.dominantColor} rounded="rounded-full"
          className="w-[min(46vw,46vh)] aspect-square shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]" />
      </div>
    </div>
  );
}
