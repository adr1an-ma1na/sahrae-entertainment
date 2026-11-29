import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Play, Info, Star, Swords, RotateCcw } from 'lucide-react';
import { getImageUrl, type MediaItem } from '../services/tmdb';
import { champion, nextPair, notePassedOver, pickContenders, readSeen, roundsFor } from '../services/faceoff';
import { haptics } from '../services/haptics';

/**
 * Face-off (services/faceoff.ts): four titles that fit, two at a time; the viewer picks
 * until one is left, and that one is theirs. Three taps to a decision, and the pick
 * comes with what it won against, so it feels chosen rather than handed over.
 */
export default function FaceOff({ pool, type, onPlay, onClose }: {
  pool: MediaItem[];
  type: 'movie' | 'tv';
  onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void;
  onClose: () => void;
}) {
  const [round, setRound] = useState(0);
  const contenders = useMemo(() => pickContenders(pool, readSeen()), [pool, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const [winners, setWinners] = useState<MediaItem[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const pair = nextPair(contenders, winners);
  const pick = champion(contenders, winners);
  const total = roundsFor(contenders);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const choose = (m: MediaItem) => {
    if (chosen !== null) return;
    haptics.tap();
    setChosen(m.id);
    // A moment to see the choice land, then the next pair.
    window.setTimeout(() => { setWinners((w) => [...w, m]); setChosen(null); }, 260);
  };
  const losers = pick ? contenders.filter((m) => m.id !== pick.id) : [];
  const again = () => { notePassedOver(contenders.map((m) => m.id)); setWinners([]); setRound((r) => r + 1); };
  const go = (details: boolean) => {
    if (!pick) return;
    notePassedOver(losers.map((m) => m.id));
    onClose();
    onPlay(pick.id, pick.media_type || type, details);
  };
  const name = (m: MediaItem) => m.title || m.name || '';
  const year = (m: MediaItem) => (m.release_date || m.first_air_date || '').slice(0, 4);

  // On the page itself: inside Home it sat under the side menu (the section moves in, and that makes it its own layer).
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Face-off" data-tv-layer
      className="dark fixed inset-0 z-[120] bg-zinc-950 overflow-y-auto animate-in fade-in duration-200">
      <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 md:py-10 min-h-full flex flex-col">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="lux-kicker mb-2"><Swords className="w-3.5 h-3.5" />Face-off</p>
            <h2 className="lux-title text-2xl md:text-4xl leading-tight">
              {pick ? 'Your pick for tonight' : contenders.length < 2 ? 'Not enough to choose between' : 'Which would you rather watch?'}
            </h2>
            {pair && <p className="mt-2 text-sm text-zinc-400">Choice {winners.length + 1} of {total}. Go with your gut.</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" data-tv-focusable data-tv-close
            className="shrink-0 w-10 h-10 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white"><X className="w-5 h-5" /></button>
        </div>

        {pair && (
          <div key={`${round}-${winners.length}`} className="mt-6 md:mt-10 grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {pair.map((m, i) => (
              <button key={m.id} type="button" onClick={() => choose(m)} data-tv-focusable {...(i === 0 ? { 'data-tv-autofocus': true } : {})}
                className={`group relative text-left rounded-2xl overflow-hidden border transition-all duration-200 ${chosen === m.id ? 'border-amber-400 scale-[1.02]' : chosen !== null ? 'border-white/10 opacity-40 scale-[0.98]' : 'border-white/10 hover:border-amber-400/70 hover:scale-[1.01]'}`}>
                <div className="relative aspect-video bg-zinc-900">
                  <img src={getImageUrl(m.backdrop_path, 'w780')} alt="" className="absolute inset-0 w-full h-full object-cover" loading="eager" decoding="async" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-4 md:p-5">
                    <p className="text-lg md:text-2xl font-bold text-white leading-tight">{name(m)}</p>
                    <p className="mt-1 text-xs md:text-sm text-zinc-300 flex items-center gap-2">
                      {year(m) && <span>{year(m)}</span>}
                      {m.vote_average ? <span className="flex items-center gap-1"><Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />{m.vote_average.toFixed(1)}</span> : null}
                    </p>
                  </div>
                </div>
                <p className="p-4 md:p-5 text-sm text-zinc-300 line-clamp-3 bg-zinc-950">{m.overview || 'No description yet.'}</p>
              </button>
            ))}
          </div>
        )}
        {pair && <p className="mt-4 text-center text-xs text-zinc-500">The one you pass over steps aside. Three choices, then it is yours.</p>}

        {pick && (
          <div key={`pick-${round}`} className="mt-6 md:mt-10 animate-in fade-in zoom-in-95 duration-300">
            <div className="relative rounded-2xl overflow-hidden border border-amber-400/60">
              <div className="relative aspect-video md:aspect-[21/9] bg-zinc-900">
                <img src={getImageUrl(pick.backdrop_path, 'w1280')} alt="" className="absolute inset-0 w-full h-full object-cover" loading="eager" />
                <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-5 md:p-8">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-400">You chose</p>
                  <p className="mt-1 text-2xl md:text-5xl font-bold text-white leading-tight">{name(pick)}</p>
                  {losers.length > 0 && (
                    <p className="mt-2 text-sm md:text-base text-zinc-300">Over {losers.map(name).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</p>
                  )}
                </div>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => go(false)} data-tv-focusable data-tv-autofocus className="lux-btn px-7 py-3 font-bold flex items-center gap-2"><Play className="w-5 h-5 fill-current" /> Play now</button>
              <button type="button" onClick={() => go(true)} data-tv-focusable className="px-5 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold flex items-center gap-2"><Info className="w-4 h-4" /> Details</button>
              <button type="button" onClick={again} data-tv-focusable className="px-5 py-3 rounded-full text-zinc-300 hover:text-white font-semibold flex items-center gap-2"><RotateCcw className="w-4 h-4" /> Four new ones</button>
            </div>
          </div>
        )}

        {!pair && !pick && (
          <p className="mt-6 text-zinc-400">Try a little more time or another mood, then start a face-off again.</p>
        )}
      </div>
    </div>,
    document.body,
  );
}
