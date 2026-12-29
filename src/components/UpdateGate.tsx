import { useEffect, useRef, useState } from 'react';
import { isTelevision } from '../tv/spatialNavigation';
import { AWAY_MS, RECHECK_MS, mayPrompt, problemText, sizeLabel } from '../services/updateCore';
import { SHOW_UPDATE_EVENT, checkUpdate, knownUpdate, mentioned, pagesWork, runUpdate, type Progress, type Update } from '../services/updates';

/** Something is playing that an update would cut off. */
function busyNow(): boolean {
  const c = document.documentElement.classList;
  if (c.contains('player-open') || c.contains('sports-open')) return true;
  if (navigator.mediaSession?.playbackState === 'playing') return true;
  return Array.from(document.querySelectorAll<HTMLMediaElement>('video,audio')).some((m) => !m.paused && !m.muted && m.currentTime > 0);
}

/**
 * The update screen (owner, 2026-12-12: "there's a new update, press OK, that's
 * the first thing that happens, loads, then the app opens"). Nothing is drawn
 * and nothing waits unless there really is one: the check runs beside the
 * opening. One found late, or while something plays, is kept for the next time
 * Sahrae opens. If an update cannot finish, Sahrae can still be opened as it is.
 */
export default function UpdateGate() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const showing = useRef(false);
  showing.current = !!update;

  useEffect(() => {
    let openedAt = Date.now(), leftAt = 0, checkedAt = 0, off = false;
    let waiting: Update | null = null;
    const offer = (u: Update | null) => {
      if (off || showing.current || !u) return;
      if (mayPrompt(openedAt, Date.now(), busyNow())) { waiting = null; showing.current = true; mentioned(u); setUpdate(u); } else waiting = u;
    };
    const look = () => {
      checkedAt = Date.now();
      void knownUpdate().then(offer);
      void checkUpdate().then(offer);
    };
    look();
    // The app is up and has stayed up for a moment: an update on trial is kept.
    const ok = window.setTimeout(pagesWork, 4000);
    const onVisible = () => {
      if (document.hidden) { leftAt = Date.now(); return; }
      if (!leftAt || Date.now() - leftAt < AWAY_MS) return;
      openedAt = Date.now();
      if (waiting) offer(waiting); else if (Date.now() - checkedAt > RECHECK_MS) look();
    };
    const onAsked = (e: Event) => { const u = (e as CustomEvent<Update>).detail; if (off || showing.current || !u) return; showing.current = true; mentioned(u); setUpdate(u); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(SHOW_UPDATE_EVENT, onAsked);
    return () => { off = true; clearTimeout(ok); window.removeEventListener(SHOW_UPDATE_EVENT, onAsked); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  const phase = progress?.phase;
  const stopped = phase === 'error' || phase === 'cancelled';

  // The opening behind it ends quietly, and the remote lands on the button.
  useEffect(() => {
    document.documentElement.classList.toggle('update-open', !!update);
    if (!update) return;
    window.dispatchEvent(new Event('sahrae:update-open'));
    const focus = () => button.current?.focus();
    focus();
    const t = window.setTimeout(focus, 1200);
    return () => clearTimeout(t);
  }, [update, stopped]);

  if (!update) return null;
  const tv = isTelevision();
  const close = () => { setUpdate(null); setProgress(null); window.dispatchEvent(new Event('sahrae:screen-ready')); };
  const go = () => {
    setProgress({ phase: 'loading', percent: 0, problem: '' });
    void runUpdate(update, (p) => { if (p.phase === 'none') close(); else setProgress(p); });
  };

  const size = sizeLabel(update.bytes);
  const percent = progress?.percent ?? 0;
  const title = stopped ? 'Not updated yet' : !progress ? 'There is a new update' : phase === 'installing' ? 'Almost there' : phase === 'opening' ? 'Opening Sahrae' : 'Updating Sahrae';
  const text = stopped ? problemText(phase === 'cancelled' ? 'cancelled' : progress!.problem, tv)
    : phase === 'installing' ? 'The download has opened in your browser. When it finishes, open it and choose Update.'
    : progress ? 'Please keep Sahrae open. This only takes a moment.'
    : update.kind === 'app' ? 'This one is a new app. Press OK to download it in your browser, then install it over this one. You stay signed in and nothing is lost.'
    : 'Press OK and Sahrae opens on the new version. You stay signed in and nothing is lost.';

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="update-title" data-tv-layer data-update-gate
      className="dark fixed inset-0 z-[400] grid place-items-center bg-zinc-950 px-6 text-center">
      <div className="w-full max-w-md" aria-live="polite">
        <p className="text-sm font-semibold tracking-[0.35em] text-amber-400">SAHRAE</p>
        <h2 id="update-title" className="mt-5 text-3xl md:text-4xl font-bold text-white">{title}</h2>
        <p className="mt-3 text-base text-zinc-300 leading-relaxed">{text}</p>
        {!progress && size && <p className="mt-2 text-sm text-zinc-400">{size}</p>}
        {progress && !stopped && phase !== 'installing' && (
          <div className="mt-8 h-1.5 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-label="Updating" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent >= 0 ? percent : undefined}>
            <div className={`h-full w-full origin-left rounded-full bg-amber-400 transition-transform duration-300 ${percent < 0 ? 'animate-pulse' : ''}`} style={{ transform: `scaleX(${percent < 0 ? 1 : Math.max(0.03, percent / 100)})` }} />
          </div>
        )}
        {(!progress || stopped) && (
          <div className="mt-8 flex flex-col items-center gap-3">
            <button ref={button} onClick={go} data-tv-focusable data-tv-autofocus className="btn-gold min-w-48 px-10 py-3.5 rounded-full text-lg font-bold">{stopped ? 'Try again' : 'OK'}</button>
            {(stopped || update.kind === 'app') && <button onClick={close} data-tv-focusable className="px-6 py-3 rounded-full text-sm font-semibold text-zinc-300 hover:text-white">Open Sahrae without updating</button>}
          </div>
        )}
      </div>
    </div>
  );
}
