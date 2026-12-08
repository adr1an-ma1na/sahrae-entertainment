import { useEffect, useState } from 'react';
import { Loader2, Shuffle, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useMusic } from '../hooks/useMusic';
import { DJ_VOICE_CHANGE, djVoiceOn, setDjVoice } from '../services/dj';
import { DJ_STYLES } from '../services/djCore';
import { LuxSeg } from './ui/Lux';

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
 * Sauti DJ on Music home (owner, 2026-12-05; 2026-12-08: "the dj looks boring, can be a
 * button of sorts"). One glowing orb: tap it and the set starts; while it plays it turns,
 * and a tap switches it up. Beside it, how the set leans (djCore DJ_STYLES), which can be
 * changed mid-set, and what the DJ is doing now.
 */
export function DjCard() {
  const { dj, startDj, djSwitch, queueSource, djStyle, setDjStyle } = useMusic();
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);
  const on = queueSource === 'DJ' && !!dj;
  const style = DJ_STYLES.find((x) => x.id === djStyle) || DJ_STYLES[0];

  const start = async () => {
    setBusy(true); setEmpty(false);
    const ok = await startDj().catch(() => false);
    setBusy(false);
    if (!ok) setEmpty(true);
  };

  return (
    <section className="dj-stage relative mb-9 flex flex-col sm:flex-row sm:items-center gap-5 md:gap-7" aria-label="Sauti DJ">
      <button onClick={on ? djSwitch : start} disabled={busy} tabIndex={0} data-tv-focusable
        aria-label={on ? 'Sauti DJ is playing. Switch it up' : busy ? 'Sauti DJ is getting ready' : `Start Sauti DJ, ${style.label}`}
        className={`dj-orb self-center sm:self-auto shrink-0 ${on ? 'is-on' : ''} ${busy ? 'is-busy' : ''}`}>
        <span aria-hidden className="dj-wave" />
        <span className="dj-mark">{busy ? <Loader2 className="w-7 h-7 animate-spin" /> : on ? <Shuffle className="w-7 h-7" /> : 'DJ'}</span>
      </button>
      <div className="min-w-0 flex-1 text-center sm:text-left">
        <p className="lux-kicker mb-1 justify-center sm:justify-start"><Sparkles className="w-3.5 h-3.5" />Sauti DJ{on ? ' · on air' : ''}</p>
        <h3 className="sauti-serif text-2xl md:text-3xl text-white leading-tight">
          {on ? dj!.title : busy ? 'Reading your library…' : <>Your music, <em className="lux-name">mixed live</em></>}
        </h3>
        <p className="text-sm text-zinc-300 mt-1 line-clamp-2" aria-live="polite">
          {on ? dj!.line : `${style.blurb}. Tap the orb to start; tap it again to switch it up.`}
        </p>
        {empty && (
          <p role="status" className="text-xs text-amber-200 mt-2">
            Nothing to play yet. Like a few songs, make a playlist or choose your artists, and the DJ has your music to work with.
          </p>
        )}
        <div className="mt-3 flex items-center gap-2 justify-center sm:justify-start max-w-full">
          <LuxSeg className="min-w-0" active={djStyle} onChange={(id) => setDjStyle(id)}
            items={DJ_STYLES.map((x) => ({ id: x.id, label: x.label }))} />
          <VoiceSwitch small />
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
      <span className="dj-orb dj-orb-sm is-on shrink-0" aria-hidden><span className="dj-mark">DJ</span></span>
      <div className="min-w-0 flex-1">
        <p className="sauti-serif text-base text-white truncate">{dj.title}</p>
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
