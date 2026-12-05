import { useEffect, useState } from 'react';
import { Headphones, Loader2, Play, Shuffle, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useMusic } from '../hooks/useMusic';
import { DJ_VOICE_CHANGE, djVoiceOn, setDjVoice } from '../services/dj';

/** The DJ's voice switch, shared by the card and the strip. */
function VoiceSwitch({ small = false }: { small?: boolean }) {
  const [voice, setVoice] = useState(djVoiceOn);
  useEffect(() => {
    const f = () => setVoice(djVoiceOn());
    window.addEventListener(DJ_VOICE_CHANGE, f);
    return () => window.removeEventListener(DJ_VOICE_CHANGE, f);
  }, []);
  const Icon = voice ? Volume2 : VolumeX;
  return (
    <button onClick={() => setDjVoice(!voice)} tabIndex={0} data-tv-focusable aria-pressed={voice}
      aria-label={voice ? 'DJ voice on, tap to turn it off' : 'DJ voice off, tap to turn it on'}
      className={`${small ? 'w-9 h-9' : 'w-11 h-11'} rounded-full glass-liquid flex items-center justify-center shrink-0 ${voice ? 'text-white' : 'text-zinc-500'}`}>
      <Icon className={small ? 'w-4 h-4' : 'w-5 h-5'} />
    </button>
  );
}

/**
 * Sauti DJ on Music home (owner, 2026-12-05): the listener's whole library played as a
 * set, each run introduced with why it is there (djCore.ts). Starts it, and while it
 * plays shows the run and "Switch it up".
 */
export function DjCard() {
  const { dj, startDj, djSwitch, queueSource } = useMusic();
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);
  const on = queueSource === 'DJ' && !!dj;

  const start = async () => {
    setBusy(true); setEmpty(false);
    const ok = await startDj().catch(() => false);
    setBusy(false);
    if (!ok) setEmpty(true);
  };

  return (
    <section className="lux-card relative overflow-hidden p-5 md:p-6 mb-8" aria-label="Sauti DJ">
      <div aria-hidden className="absolute -right-20 -top-24 w-72 h-72 rounded-full blur-3xl opacity-35 pointer-events-none"
        style={{ background: 'radial-gradient(closest-side, rgb(var(--acc-rgb)), transparent)' }} />
      <div className="relative flex flex-col sm:flex-row sm:items-center gap-4">
        <span className="w-14 h-14 rounded-2xl bg-sauti flex items-center justify-center shrink-0 shadow-lg">
          <Headphones className="w-7 h-7 text-amber-950" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="lux-kicker mb-1"><Sparkles className="w-3.5 h-3.5" />Sauti DJ{on ? ' · playing' : ''}</p>
          <h3 className="text-xl md:text-2xl font-display font-bold text-white leading-tight">
            {on ? dj!.title : 'Your whole library, mixed and introduced'}
          </h3>
          <p className="text-sm text-zinc-300 mt-1 line-clamp-2">
            {on ? dj!.line : 'What you have on repeat, throwbacks, songs you saved and forgot, and new music close to your taste. It says why each run is playing and learns from what you skip.'}
          </p>
          {empty && (
            <p role="status" className="text-xs text-amber-200 mt-2">
              Nothing to play yet. Like a few songs, make a playlist or choose your artists, and the DJ has your music to work with.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {on ? (
            <button onClick={djSwitch} tabIndex={0} data-tv-focusable className="lux-btn px-5 py-2.5 text-sm">
              <Shuffle className="w-4 h-4" /> Switch it up
            </button>
          ) : (
            <button onClick={start} disabled={busy} tabIndex={0} data-tv-focusable className="lux-btn px-5 py-2.5 text-sm disabled:opacity-70">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />} {busy ? 'Getting ready' : 'Start the DJ'}
            </button>
          )}
          <VoiceSwitch />
        </div>
      </div>
    </section>
  );
}

/** In Now Playing while the DJ plays: the run, its reason, and another kind of run. */
export function DjStrip() {
  const { dj, djSwitch } = useMusic();
  if (!dj) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl glass-liquid px-3.5 py-2.5 mt-4 shrink-0" aria-label="Sauti DJ">
      <span className="px-2 py-0.5 rounded-full bg-sauti text-amber-950 text-[11px] font-extrabold tracking-wider shrink-0">DJ</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-white truncate">{dj.title}</p>
        <p className="text-xs text-zinc-300 line-clamp-2">{dj.line}</p>
      </div>
      <button onClick={djSwitch} tabIndex={0} data-tv-focusable
        className="shrink-0 h-9 px-3 rounded-full text-xs font-semibold text-white hover:bg-white/10 flex items-center gap-1.5">
        <Shuffle className="w-4 h-4" /> Switch it up
      </button>
      <VoiceSwitch small />
    </div>
  );
}
