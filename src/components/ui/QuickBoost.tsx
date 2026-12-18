import { useEffect, useState } from 'react';
import { AudioWaveform, SlidersHorizontal, Waves } from 'lucide-react';
import { EQ_SAVED, loadEq, nativeEqActive, quickOn, saveEq, toggleQuick } from '../../services/eq';
import { haptics } from '../../services/haptics';
import { hifiAvailable } from '../../services/hifiAudio';
import { useMusic } from '../../hooks/useMusic';

/**
 * Bass + and Treble +, one tap each and each on its own (owner, 2026-12-06), beside the
 * equaliser in Now Playing. Tap again to put the sound back as it was. They follow the
 * equaliser's own settings, so the panel and these always agree.
 * With `onEq` (the music player) the panel's own button joins them: three equal parts.
 */
export default function QuickBoost({ onEq }: { onEq?: () => void } = {}) {
  const { active, eqReachable } = useMusic();
  const [eq, setEq] = useState(() => loadEq());
  useEffect(() => {
    const f = () => setEq(loadEq());
    window.addEventListener(EQ_SAVED, f);
    return () => window.removeEventListener(EQ_SAVED, f);
  }, []);

  const tap = (which: 'bass' | 'treble') => {
    const next = toggleQuick(loadEq(), which);
    saveEq(next);
    setEq(next);
    haptics.tap();
  };

  const pill = (which: 'bass' | 'treble', label: string, Icon: typeof Waves) => {
    const on = quickOn(eq, which);
    const cls = `${onEq ? '' : 'flex items-center gap-1.5 px-4 py-1.5 rounded-full text-sm font-semibold transition-colors '}${on ? 'bg-sauti text-amber-950 shadow' : 'text-white hover:bg-white/10'}`;
    return (
      <button key={which} onClick={() => tap(which)} tabIndex={0} data-tv-focusable aria-pressed={on} className={cls}
        aria-label={`${label}: ${on ? 'on, tap to turn off' : 'off, tap to turn on'}`}>
        <Icon className="w-4 h-4" /> {label}
      </button>
    );
  };

  // On the website a song plays inside YouTube's own player, whose sound never passes
  // through Sahrae (eqWeb.ts), so these cannot change it. Said where they are, once one
  // is on, rather than leaving a button that seems to do nothing (owner, 2026-12-05).
  const outOfReach = active && !eqReachable && !nativeEqActive() && !hifiAvailable();
  const anyOn = quickOn(eq, 'bass') || quickOn(eq, 'treble');

  // One control, two halves: each half is its own switch.
  return (
    <div className="flex flex-col items-center gap-2">
      <div role="group" aria-label="Quick sound" className={onEq ? 'np-row glass-liquid' : 'inline-flex items-center gap-1 p-1 rounded-full glass-liquid'}>
        {pill('bass', 'Bass +', Waves)}
        {!onEq && <span aria-hidden className="w-px h-5 bg-white/15" />}
        {pill('treble', 'Treble +', AudioWaveform)}
        {onEq && <button onClick={onEq} tabIndex={0} data-tv-focusable className="text-white hover:bg-white/10" aria-label="Equalizer and volume boost"><SlidersHorizontal className="w-4 h-4" /> Equalizer</button>}
      </div>
      {outOfReach && anyOn && (
        <p role="status" className="max-w-xs text-center text-[11px] leading-snug text-amber-200/90">
          On the website, songs play inside YouTube's player, so their sound can't be changed here.
          Bass + and Treble + work on podcasts here, and on everything in the Sahrae app.
        </p>
      )}
    </div>
  );
}
