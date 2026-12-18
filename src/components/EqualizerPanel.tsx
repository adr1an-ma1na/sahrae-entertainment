import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { X, SlidersHorizontal, Sparkles, Waves, Timer, Volume2, AudioWaveform, Gauge, Gem } from 'lucide-react';
import { EqSettings, EQ_FREQS, EQ_PRESETS, loadEq, saveEq, nativeEqActive, withPreset } from '../services/eq';
import { SIGNATURES, BOOST_MAX_MB, bassDb, boostPercent, trebleDb } from '../services/eqCore';
import EqCurve from './ui/EqCurve';
import { isTelevision } from '../tv/spatialNavigation';
import { useMusic } from '../hooks/useMusic';
import { hifiAvailable } from '../services/hifiAudio';

/** Bass, treble, volume, the curve and the signatures. Music has no timer (owner, 2026-12-18). */
const fmtDb = (mb: number) => `${mb > 0 ? '+' : ''}${(mb / 100).toFixed(0)} dB`;

export default function EqualizerPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [eq, setEq] = useState<EqSettings>(() => loadEq());
  const { crossfade, setCrossfade, eqReachable, active, setVideoCovered } = useMusic();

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
      <div className="relative w-full sm:max-w-lg lg:max-w-6xl glass rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto custom-scrollbar animate-in slide-in-from-bottom-4 duration-300">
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
          <div className="mx-4 lg:mx-6 mt-4 lg:mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 lg:py-2">
            <p className="text-xs text-amber-200 leading-relaxed">
              On the website, songs play inside YouTube's player, so this shapes podcasts, downloads and radio only.
              In the Sahrae app on Android it shapes songs too.
            </p>
          </div>
        )}

        {/* Wide screens and TVs: two columns, so everything is on screen at once (owner,
            2026-12-18). On a phone the boosts come first. */}
        <div className={`p-4 lg:px-6 grid gap-5 lg:grid-cols-2 lg:gap-8 transition-opacity ${eq.on ? '' : 'opacity-50'}`}>
          <div className="space-y-5 lg:space-y-4 min-w-0">
          <div className="space-y-3">
            <Title icon={Volume2}>Boost</Title>
            <Row icon={Waves} label="Bass" value={`+${bassDb(eq.bass).toFixed(1)} dB`}>
              <input type="range" min={0} max={1000} step={10} value={eq.bass} onChange={(e) => commit({ ...eq, bass: Number(e.target.value), on: true, qb: null })} tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Bass" />
            </Row>
            <Row icon={AudioWaveform} label="Treble" value={`+${trebleDb(eq.treble ?? 0).toFixed(1)} dB`}>
              <input type="range" min={0} max={1000} step={10} value={eq.treble ?? 0} onChange={(e) => commit({ ...eq, treble: Number(e.target.value), on: true, qt: null })} tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Treble" />
            </Row>
            <Row icon={Volume2} label="Volume" value={`${boostPercent(eq.boost ?? 0)}%`}>
              <input type="range" min={0} max={BOOST_MAX_MB} step={25} value={eq.boost ?? 0} onChange={(e) => commit({ ...eq, boost: Number(e.target.value), on: true })} tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Volume" />
            </Row>
            <Row icon={Gauge} label="Loudness" value={`${Math.round((eq.loud ?? 0) / 20)}%`}>
              <input type="range" min={0} max={2000} step={50} value={eq.loud ?? 0} onChange={(e) => commit({ ...eq, loud: Number(e.target.value), on: true })} tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Loudness" />
            </Row>
            <Row icon={Sparkles} label="Spatial 3D" value={`${Math.round(eq.spatial / 10)}%`}>
              <input type="range" min={0} max={1000} step={10} value={eq.spatial} onChange={(e) => commit({ ...eq, spatial: Number(e.target.value), on: true })} tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Spatial 3D" />
            </Row>
          </div>

          <div className="space-y-3">
            <Title icon={SlidersHorizontal}>Equalizer</Title>
          {/* Narrower on a short window, so the whole panel stays on screen. */}
          {!isTelevision() && <div className="mx-auto w-full lg:max-w-[max(17rem,calc((100vh-31rem)*1.9))]"><EqCurve bands={eq.bands} dimmed={!eq.on} onChange={setBand} bass={eq.bass} treble={eq.treble} /></div>}
            {isTelevision() && EQ_FREQS.map((freq, i) => (
              <Row key={freq} label={freq} value={fmtDb(eq.bands[i] ?? 0)}>
                <input type="range" min={-1500} max={1500} step={100} value={eq.bands[i] ?? 0} onChange={(e) => setBand(i, Number(e.target.value))}
                  tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label={`${freq} gain`} />
              </Row>
            ))}
          </div>
          </div>

          <div className="space-y-5 lg:space-y-4 min-w-0">
          {/* Signatures: whole voicings in the manner of high-end hi-fi (eqCore.ts). */}
          <div>
            <p className="flex items-center gap-1.5 text-xs font-bold text-sauti uppercase tracking-wider mb-2.5"><Gem className="w-3.5 h-3.5" /> Signatures</p>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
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
          <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1 lg:flex-wrap lg:overflow-visible">
            {Object.keys(EQ_PRESETS).filter((name) => !signatureNames.has(name)).map((name) => (
              <button key={name} onClick={() => usePreset(name)} tabIndex={0} data-tv-focusable
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${eq.preset === name ? 'bg-sauti text-amber-950 border-transparent' : 'glass-liquid text-white border-transparent'}`}>
                {name}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <Row icon={Timer} label="Crossfade" value={crossfade > 0 ? `${crossfade}s` : 'Off'}>
              <input type="range" min={0} max={12} step={1} value={crossfade} onChange={(e) => setCrossfade(Number(e.target.value))} tabIndex={0} data-tv-focusable className="w-full min-w-0 h-1.5 cursor-pointer" style={{ accentColor: 'var(--acc-400)' }} aria-label="Crossfade" />
            </Row>
            <p className="text-[11px] text-zinc-500 leading-relaxed">Crossfade fades each song out into the next. Boosts are held by a limiter, so louder is not distorted.</p>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type Icon = typeof Waves;

function Title({ icon: I, children }: { icon: Icon; children: ReactNode }) {
  return <p className="flex items-center gap-1.5 text-xs font-bold text-sauti uppercase tracking-wider"><I className="w-3.5 h-3.5" /> {children}</p>;
}

/** Name, slider, value: the same three columns on every line, so the sliders share their edges. */
function Row({ icon: I, label, value, children }: { icon?: Icon; label: string; value: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)_4rem] items-center gap-3">
      <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-300">{I && <I className="w-3.5 h-3.5 text-sauti shrink-0" />} {label}</span>
      {children}
      <span className="text-right text-[11px] font-semibold text-zinc-300 tabular">{value}</span>
    </div>
  );
}
