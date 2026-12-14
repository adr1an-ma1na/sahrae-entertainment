import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMusic, useMusicPosition } from '../hooks/useMusic';
import { setTvAmbient } from '../tv/spatialNavigation';
import { LevelBars } from './ui/SideNowPlaying';
import { AMBIENT_IDLE_MS, DRIFT_MS, ambientDue, isMusicRoute, keepAwake, clockOf, shareOf, softArt, spotAt, timeOfDay, wakesAmbient } from '../services/ambientCore';

/**
 * The TV's resting screen while music plays (services/ambientCore.ts says why
 * and what). Comes up after AMBIENT_IDLE_MS with no press; the first press only
 * puts it away (spatialNavigation asks setTvAmbient before anything else), and
 * the keys that only steer the music pass straight through to it.
 */
export default function AmbientMusic() {
  const { current, isPlaying, queue, index, duration, videoMode, songVideo } = useMusic();
  const [on, setOn] = useState(false);
  const lastInput = useRef(Date.now());
  const onRef = useRef(false);
  onRef.current = on;
  const state = useRef({ hasTrack: false, playing: false, video: false });
  state.current = { hasTrack: !!current, playing: isPlaying, video: videoMode && songVideo === 'video' };

  // Every press passes here first; while the screen is up, a press only puts it away.
  useEffect(() => {
    setTvAmbient((e) => {
      lastInput.current = Date.now();
      if (!onRef.current) return false;
      if (e && !wakesAmbient(e.key)) return false;
      onRef.current = false;
      setOn(false);
      return true;
    });
    const touched = () => {
      lastInput.current = Date.now();
      if (onRef.current) { onRef.current = false; setOn(false); }
    };
    window.addEventListener('pointermove', touched, { passive: true });
    window.addEventListener('pointerdown', touched, { passive: true });
    window.addEventListener('wheel', touched, { passive: true });
    const tick = window.setInterval(() => {
      const c = document.documentElement.classList;
      const covered = document.hidden || c.contains('player-open') || c.contains('sports-open') || c.contains('tv-pointer') || state.current.video;
      if (onRef.current) {
        // Nothing left to show, or a film or the music video took the screen.
        if (!state.current.hasTrack || covered) { onRef.current = false; setOn(false); }
        return;
      }
      if (ambientDue({ tv: true, ...state.current, covered, onMusic: isMusicRoute(window.location.hash), idleMs: Date.now() - lastInput.current })) { onRef.current = true; setOn(true); }
    }, 1000);
    return () => {
      setTvAmbient(null);
      window.removeEventListener('pointermove', touched);
      window.removeEventListener('pointerdown', touched);
      window.removeEventListener('wheel', touched);
      window.clearInterval(tick);
    };
  }, []);

  // The screen stays awake while music plays; the TV's own sleep would stop the song.
  useEffect(() => {
    if (!keepAwake({ tv: true, playing: isPlaying })) return;
    type Lock = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Lock> } };
    if (!nav.wakeLock) return;
    let lock: Lock | null = null, live = true;
    const take = () => {
      if (!live || document.visibilityState !== 'visible' || lock) return;
      nav.wakeLock!.request('screen').then((l) => { if (live) lock = l; else void l.release().catch(() => {}); }).catch(() => { /* asked again on return */ });
    };
    // Android lets it go when Sahrae leaves the screen: taken again on return.
    const onVis = () => { if (document.visibilityState === 'visible') { lock = null; take(); } };
    take();
    document.addEventListener('visibilitychange', onVis);
    return () => { live = false; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => {}); };
  }, [isPlaying]);

  if (!on || !current) return null;
  const next = queue[index + 1];
  const art = current.artworkLarge || current.artwork;
  return createPortal(
    <div className="amb" aria-label={`${'Now playing'}: ${current.title}, ${current.artist}`}
      style={{ '--amb-c': current.dominantColor || '#b45309' } as React.CSSProperties}>
      {/* Keyed by song: the next one fades in over the last. */}
      <div key={`bg-${current.id}`} className="amb-bg" style={{ backgroundImage: art ? `url("${softArt(art)}")` : undefined }} aria-hidden />
      <div className="amb-veil" aria-hidden />
      <span className="amb-brand brand-mark" aria-hidden><span className="text-gold">SAHRAE</span></span>
      <Clock />
      <Stage key={`st-${current.id}`}>
        <div className="amb-art">
          <span className="amb-glow" aria-hidden />
          {art ? <img src={art} alt="" /> : <span className="amb-noart" aria-hidden />}
        </div>
        <div className="amb-text">
          <p className="amb-kicker"><LevelBars on={isPlaying} /> {(isPlaying ? 'Now playing' : 'Paused')}</p>
          <h2 className="amb-title">{current.title}</h2>
          <p className="amb-artist">{current.artist}</p>
          <Progress duration={duration} />
          {next && <p className="amb-next">{'Up next'} · <b>{next.title}</b> · {next.artist}</p>}
        </div>
      </Stage>
      <p className="amb-hint">{'Press any button to go back'}</p>
    </div>,
    document.body,
  );
}

/** The cover and words, moving to a new place every DRIFT_MS (fading out, moving, fading in). */
function Stage({ children }: { children: React.ReactNode }) {
  const [n, setN] = useState(0);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    let fade = 0;
    const every = window.setInterval(() => {
      setMoving(true);
      fade = window.setTimeout(() => { setN((x) => x + 1); setMoving(false); }, 950);
    }, DRIFT_MS);
    return () => { window.clearInterval(every); window.clearTimeout(fade); };
  }, []);
  const s = spotAt(n);
  return (
    <div className={`amb-stage ${moving ? 'is-moving' : ''}`} style={{ transform: `translate3d(${s.x}vw, ${s.y}vh, 0)` }}>
      {children}
    </div>
  );
}

/** How far along, on its own so only it redraws as the song plays. */
function Progress({ duration }: { duration: number }) {
  const at = useMusicPosition();
  if (!(duration > 0)) return null;
  return (
    <div className="amb-progress">
      <span>{clockOf(at)}</span>
      <span className="amb-line"><i style={{ width: `${shareOf(at, duration) * 100}%` }} /></span>
      <span>{clockOf(duration)}</span>
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 15_000); return () => window.clearInterval(t); }, []);
  return <span className="amb-clock">{timeOfDay(now)}</span>;
}

export { AMBIENT_IDLE_MS };
