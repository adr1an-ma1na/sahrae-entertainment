import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { X, SlidersHorizontal, Sparkles, Waves, Moon, Timer, Volume2, AudioWaveform, Gem } from 'lucide-react';
import { EqSettings, EQ_FREQS, EQ_PRESETS, loadEq, saveEq, nativeEqActive, withPreset } from '../services/eq';
import { SIGNATURES, BOOST_MAX_MB, bassDb, boostPercent, trebleDb } from '../services/eqCore';
import EqCurve from './ui/EqCurve';
import { isTelevision } from '../tv/spatialNavigation';
import { useMusic } from '../hooks/useMusic';
import { hifiAvailable } from '../services/hifiAudio';

const fmtDb = (mb: number) => `${mb > 0 ? '+' : ''}${(mb / 100).toFixed(0)} dB`;

export default function EqualizerPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [eq, setEq] = useState<EqSettings>(() => loadEq());
  const { crossfade, setCrossfade, sleepTimer, setSleepTimer, eqReachable, active, setVideoCovered } = useMusic();
  // The length chosen, kept apart from the countdown, so its chip stays lit (QA: it went dark after 15 s).
  const [sleepPick, setSleepPick] = useState(() => [300, 600, 900, 1800, 2700, 3600].find((v) => v >= sleepTimer) || 0);

  // The song keeps playing; its picture waits behind the panel.
  useEffect(() => {
    if (!open) return;
    setVideoCovered(true);
    return () => setVideoCovered(false);
  }, [open, setVideoCovered]);

  // Re-read on open so it reflects anything changed elsewhere.
  useEffect(() => { if (open) setEq(loadEq()); }, [open]);

  // The curve answers every finger movement; the sound follows a few times a second.
  const saveTimer = useRef(0);
  const commit = (next: EqSettings) => {
    setEq(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveEq(next), 70);
  };

  const setBand = (i: number, v: number) => {
    const bands = eq.bands.slice(); bands[i] = v;
    commit({ ...eq, bands, preset: 'Custom', on: true });
  };
  const usePreset = (name: string) => commit(withPreset(eq, name));
  const signatureNames = new Set(SIGNATURES.map((s) => s.name));

  const trapRef = useFocusTrap<HTMLDivElement>(open);
  if (!open) return null;

  // The sliders genuinely cannot affect YouTube playback: that audio lives in a
  // cross-origin iframe and never reaches this page. Saying so beats letting
  // someone drag a control that does nothing and conclude the app is broken —
  // which is what happened while this panel was native-only and inert on web.
  const fx = nativeEqActive();
  const inert = active && !eqReachable && !fx;

  return (
    <div ref={trapRef} role="dialog" aria-modal="true" aria-label="Sound" data-tv-layer className="lux-stage fixed inset-0 z-[135] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg glass rounded-t-3xl sm:rounded-3xl max-h-[88vh] overflow-y-auto custom-scrollbar animate-in slide-in-from-bottom-4 duration-300">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 p-4 border-b border-white/10 glass">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-sauti flex items-center justify-center shrink-0"><SlidersHorizontal className="w-5 h-5 text-amber-950" /></span>
            <div className="min-w-0">
              <p className="text-white font-display font-bold text-lg leading-tight">Equalizer</p>
              <p className="text-[11px] text-zinc-400 truncate">{eq.on ? eq.preset : 'Off'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* master switch */}
            <button onClick={() => commit({ ...eq, on: !eq.on })} tabIndex={0} data-tv-focusable aria-pressed={eq.on}
              className={`relative w-14 h-8 rounded-full transition-colors ${eq.on ? 'bg-sauti' : 'bg-white/15'}`}>
              <span className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow transition-all ${eq.on ? 'left-7' : 'left-1'}`} />
            </button>
            <button onClick={onClose} tabIndex={0} data-tv-focusable data-tv-close className="w-10 h-10 rounded-full glass-liquid flex items-center justify-center text-white" aria-label="Close"><X className="w-5 h-5" /></button>
          </div>
        </div>

        {/* What the equaliser reaches, said plainly. On Android its effects sit on
            the phone's output and shape everything (AudioFx.java). On a phone that
            refuses them, songs move to Sahrae's own engine (hifiAudio.ts). On the
            web a song plays inside YouTube's player, out of reach. */}
        {fx ? null : hifiAvailable() ? (
          !(eq.on && !inert) && (
            <div className="mx-4 mt-4 rounded-xl border px-3.5 py-3" style={{ borderColor: 'rgb(var(--acc-rgb) / .35)', background: 'rgb(var(--acc-rgb) / .10)' }}>
              <p className="text-xs text-zinc-200 leading-relaxed">{eq.on ? 'Moving this song to Sahrae\'s audio engine. If it cannot be fetched, it stays in YouTube\'s player for now and the next song tries again.' : 'Switch it on to shape what you hear.'}</p>
            </div>
          )
        ) : inert && (
          <div className="mx-4 mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3">
            <p className="text-xs text-amber-200 leading-relaxed">
              On the web, a song plays inside YouTube's own player, so its sound never passes through
              Sahrae and the equaliser cannot reach it. Here it shapes podcasts, downloads and radio;
              in the Sahrae app on Android it shapes songs too.
            </p>
          </div>
        )}

        <div className={`p-4 space-y-5 transition-opacity ${eq.on ? '' : 'opacity-50'}`}>
          {/* Signatures: whole voicings in the manner of high-end hi-fi (eqCore.ts). */}
          <div>
            <p className="flex items-center gap-1.5 text-xs font-bold text-sauti uppercase tracking-wider mb-2.5"><Gem className="w-3.5 h-3.5" /> Signatures</p>
            <div className="grid grid-cols-2 gap-2">
              {SIGNATURES.map((sig) => {
                const on = eq.on && eq.preset === sig.name;
                return (
                  <button key={sig.name} onClick={() => usePreset(sig.name)} tabIndex={0} data-tv-focusable aria-pressed={on}
                    className={`text-left rounded-2xl p-3 border transition-colors ${on ? 'border-transparent bg-sauti text-amber-950' : 'border-white/10 bg-white/5 text-white hover:bg-white/10'}`}>
                    <p className="text-sm font-bold leading-tight">{sig.name}</p>
                    <p className={`text-[11px] leading-snug mt-1 ${on ? 'text-amber-950/80' : 'text-zinc-400'}`}>{sig.line}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Presets for a kind of music, or a kind of listening */}
          <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1">
            {Object.keys(EQ_PRESETS).filter((name) => !signatureNames.has(name)).map((name) => (
              <button key={name} onClick={() => usePreset(name)} tabIndex={0} data-tv-focusable
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${eq.preset === name ? 'bg-sauti text-amber-950 border-transparent' : 'glass-liquid text-white border-transparent'}`}>
                {name}
              </button>
            ))}
          </div>

          {/* The curve to shape with a finger. A remote has no finger: the TV keeps sliders. */}
          {!isTelevision() && <EqCurve bands={eq.bands} dimmed={!eq.on} onChange={setBand} bass={eq.bass} treble={eq.treble} />}
          {isTelevision() && <div className="space-y-3.5">
            {EQ_FREQS.map((freq, i) => (
              <div key={freq} className="flex items-center gap-3">
                <span className="w-12 text-[11px] font-bold text-zinc-400 tabular shrink-0">{freq}</span>
                <input type="range" min={-1500} max={1500} step={100} value={eq.bands[i] ?? 0}
                  onChange={(e) => setBand(i, Number(e.target.value))}
                  tabIndex={0} data-tv-focusable
                  className="flex-1 h-1.5 cursor-pointer accent-amber-500" style={{ accentColor: 'var(--acc-400)' }} aria-label={`${freq} gain`} />
                <span className="w-12 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">{fmtDb(eq.bands[i] ?? 0)}</span>
              </div>
            ))}
          </div>}

          <div className="h-px bg-white/10" />

          {/* Bass + Spatial */}
          <div className="space-y-3.5">
            <div className="flex items-center gap-3">
              <span className="w-28 flex items-center gap-1.5 text-xs font-bold text-zinc-300 shrink-0"><Waves className="w-3.5 h-3.5 text-sauti" /> Bass Boost</span>
              <input type="range" min={0} max={1000} step={10} value={eq.bass}
                onChange={(e) => commit({ ...eq, bass: Number(e.target.value), on: true, qb: null })}
                tabIndex={0} data-tv-focusable className="flex-1 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Bass boost" />
              <span className="w-12 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">+{bassDb(eq.bass).toFixed(1)} dB</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-28 flex items-center gap-1.5 text-xs font-bold text-zinc-300 shrink-0"><AudioWaveform className="w-3.5 h-3.5 text-sauti" /> Treble Boost</span>
              <input type="range" min={0} max={1000} step={10} value={eq.treble ?? 0}
                onChange={(e) => commit({ ...eq, treble: Number(e.target.value), on: true, qt: null })}
                tabIndex={0} data-tv-focusable className="flex-1 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Treble boost" />
              <span className="w-12 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">+{trebleDb(eq.treble ?? 0).toFixed(1)} dB</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-28 flex items-center gap-1.5 text-xs font-bold text-zinc-300 shrink-0"><Sparkles className="w-3.5 h-3.5 text-sauti" /> Spatial 3D</span>
              <input type="range" min={0} max={1000} step={10} value={eq.spatial}
                onChange={(e) => commit({ ...eq, spatial: Number(e.target.value), on: true })}
                tabIndex={0} data-tv-focusable className="flex-1 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Spatial audio" />
              <span className="w-12 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">{Math.round(eq.spatial / 10)}%</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-28 flex items-center gap-1.5 text-xs font-bold text-zinc-300 shrink-0"><Waves className="w-3.5 h-3.5 text-sauti" /> Loudness</span>
              <input type="range" min={0} max={2000} step={50} value={eq.loud ?? 0}
                onChange={(e) => commit({ ...eq, loud: Number(e.target.value), on: true })}
                tabIndex={0} data-tv-focusable className="flex-1 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Loudness" />
              <span className="w-12 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">{Math.round((eq.loud ?? 0) / 20)}%</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-28 flex items-center gap-1.5 text-xs font-bold text-zinc-300 shrink-0"><Volume2 className="w-3.5 h-3.5 text-sauti" /> Volume Boost</span>
              <input type="range" min={0} max={BOOST_MAX_MB} step={25} value={eq.boost ?? 0}
                onChange={(e) => commit({ ...eq, boost: Number(e.target.value), on: true })}
                tabIndex={0} data-tv-focusable className="flex-1 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Volume boost" />
              <span className="w-12 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">{boostPercent(eq.boost ?? 0)}%</span>
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Boosts are held by a limiter, so louder never means distorted. The curve trims its own
              peaks; Volume Boost is how loud you want it.
            </p>
          </div>

          <div className="h-px bg-white/10" />

          {/* Crossfade + Sleep Timer */}
          <div className="space-y-4">
            <p className="text-xs font-bold text-sauti uppercase tracking-wider">Playback</p>
            
            {/* Crossfade */}
            <div className="flex items-center gap-3">
              <span className="w-28 flex items-center gap-1.5 text-xs font-bold text-zinc-300 shrink-0"><Timer className="w-3.5 h-3.5 text-sauti" /> Crossfade</span>
              <input type="range" min={0} max={12} step={1} value={crossfade}
                onChange={(e) => setCrossfade(Number(e.target.value))}
                tabIndex={0} data-tv-focusable className="flex-1 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Crossfade duration" />
              <span className="w-10 text-right text-[11px] font-semibold text-zinc-300 tabular shrink-0">{crossfade > 0 ? `${crossfade}s` : 'Off'}</span>
            </div>

            {/* Sleep Timer */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-300"><Moon className="w-3.5 h-3.5 text-sauti" /> Sleep Timer</span>
                <span className="text-[11px] font-bold text-zinc-400 tabular bg-white/5 px-2 py-0.5 rounded-md">
                  {sleepTimer > 0 ? `${Math.floor(sleepTimer / 60)}:${(sleepTimer % 60).toString().padStart(2, '0')} left` : 'Inactive'}
                </span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1">
                {([
                  { label: 'Off', val: 0 },
                  { label: '5m', val: 300 },
                  { label: '10m', val: 600 },
                  { label: '15m', val: 900 },
                  { label: '30m', val: 1800 },
                  { label: '45m', val: 2700 },
                  { label: '1h', val: 3600 }
                ]).map((t) => {
                  const isCurrent = (t.val === 0 && sleepTimer === 0) || (t.val > 0 && sleepTimer > 0 && sleepPick === t.val);
                  return (
                    <button key={t.label} onClick={() => { setSleepPick(t.val); setSleepTimer(t.val); }} aria-pressed={isCurrent} tabIndex={0} data-tv-focusable
                      className={`px-3 py-1 rounded-lg text-[10px] font-black whitespace-nowrap transition-colors ${isCurrent ? 'bg-sauti text-amber-950 font-bold' : 'glass-liquid text-zinc-300 hover:text-white'}`}>
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Crossfade fades each song out into the next. Sleep Timer pauses the music for you.
          </p>
        </div>
      </div>
    </div>
  );
}
