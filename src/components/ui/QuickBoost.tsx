import { useEffect, useState } from 'react';
import { AudioWaveform, Waves } from 'lucide-react';
import { EQ_SAVED, loadEq, quickOn, saveEq, toggleQuick } from '../../services/eq';
import { haptics } from '../../services/haptics';

/**
 * Bass + and Treble +, one tap each and each on its own (owner, 2026-12-06), beside the
 * equaliser in Now Playing. Tap again to put the sound back as it was. They follow the
 * equaliser's own settings, so the panel and these always agree.
 */
export default function QuickBoost() {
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
    const cls = `flex items-center gap-1.5 px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${on ? 'bg-sauti text-amber-950 shadow' : 'text-white hover:bg-white/10'}`;
    return (
      <button key={which} onClick={() => tap(which)} tabIndex={0} data-tv-focusable aria-pressed={on} className={cls}
        aria-label={`${label}: ${on ? 'on, tap to turn off' : 'off, tap to turn on'}`}>
        <Icon className="w-4 h-4" /> {label}
      </button>
    );
  };

  // One control, two halves: each half is its own switch.
  return (
    <div role="group" aria-label="Quick sound" className="inline-flex items-center gap-1 p-1 rounded-full glass-liquid">
      {pill('bass', 'Bass +', Waves)}
      <span aria-hidden className="w-px h-5 bg-white/15" />
      {pill('treble', 'Treble +', AudioWaveform)}
    </div>
  );
}
