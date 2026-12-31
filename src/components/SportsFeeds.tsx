import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, Gauge, Loader2, RotateCw, Signal, Zap } from 'lucide-react';
import type { Stream } from '../services/sportsStreams';
import { describeFeed, type FeedGroups } from '../services/sportsPlan';
import type { PlayerChoices } from '../services/playerChoices';

/**
 * Beside (computer) or under (phone) a playing match: its feeds in order of
 * quality, the picture's size, and the other matches on now (owner, 2026-12-30:
 * the sports player more premium, organised, and without rows that do not work).
 */
export interface OtherMatch { id: string; title: string; detail: string; open: () => void }

export default function SportsFeeds({ groups, activeId, showing, ready, heights, order, choices, others, canSee, onPick, onTrouble }: {
  groups: FeedGroups;
  activeId?: string;
  /** The picture is moving. */
  showing: boolean;
  /** Feeds loaded out of sight, that switch at once. */
  ready: Set<string>;
  /** Measured picture heights, by address. */
  heights: Record<string, number>;
  /** Every feed's id in list order: its number when its site gives no name. */
  order: string[];
  choices: PlayerChoices | null;
  others: OtherMatch[];
  /** Whether Sahrae can tell that the picture moves (the apps); the website cannot. */
  canSee: boolean;
  onPick: (id: string) => void;
  onTrouble: () => void;
}) {
  const [more, setMore] = useState(false);
  const lowPlaying = groups.low.some((s) => s.id === activeId);
  // With no full picture left, the small ones are the feeds.
  const main = groups.main.length ? groups.main : groups.low;
  const extra = groups.main.length ? groups.low : [];
  const open = more || lowPlaying;

  const row = (s: Stream, state: 'ok' | 'down') => {
    const on = s.id === activeId;
    const d = describeFeed(s.label, order.indexOf(s.id) + 1, heights[s.url || s.embed || '']);
    const status = state === 'down' ? 'Not working now' : on ? (!canSee ? 'Selected' : showing ? 'Playing' : 'Starting') : ready.has(s.id) ? 'Ready' : '';
    return (
      <button key={s.id} onClick={() => onPick(s.id)} tabIndex={0} data-tv-focusable aria-pressed={on}
        className={`w-full flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left ring-1 transition-colors ${on ? 'bg-amber-400/[0.14] ring-amber-400/50' : state === 'down' ? 'bg-white/[0.02] ring-white/[0.05]' : 'bg-white/[0.05] ring-white/[0.07] hover:bg-white/[0.09]'}`}>
        <span className={`grid place-items-center w-9 h-9 rounded-full shrink-0 ${on ? 'bg-amber-400 text-amber-950' : 'bg-white/[0.07] text-zinc-300'}`}>
          {on ? (showing || !canSee ? <Check className="w-4 h-4" /> : <Loader2 className="w-4 h-4 animate-spin" />) : state === 'down' ? <RotateCw className="w-4 h-4" /> : ready.has(s.id) ? <Zap className="w-4 h-4" /> : <Signal className="w-4 h-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-semibold ${state === 'down' ? 'text-zinc-400' : 'text-white'}`}>{d.name}</span>
          {(status || d.language) && <span className={`block truncate text-xs ${on ? 'text-amber-300' : 'text-zinc-400'}`}>{[status, d.language].filter(Boolean).join(' · ')}</span>}
        </span>
        {d.quality && <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular text-zinc-200 ring-1 ring-white/20">{d.quality}</span>}
      </button>
    );
  };

  const heading = (text: string, icon?: ReactNode) => (
    <h4 className="flex items-center gap-2 px-1 text-sm font-semibold text-zinc-300">{icon}{text}</h4>
  );

  return (
    <div className="flex flex-col gap-6 pb-6 lg:pb-0">
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          {heading('Feeds')}
          {(main.length + extra.length) > 1 && (
            <button onClick={onTrouble} tabIndex={0} data-tv-focusable className="rounded-full px-3 py-1.5 text-xs font-semibold text-zinc-300 bg-white/[0.06] hover:bg-white/[0.12] transition-colors">Not playing?</button>
          )}
        </div>
        {main.map((s) => row(s, 'ok'))}
        {extra.length + groups.down.length > 0 && (
          <>
            <button onClick={() => setMore((v) => !v)} aria-expanded={open} tabIndex={0} data-tv-focusable
              className="flex items-center gap-2 self-start rounded-full px-1 py-2 text-sm font-semibold text-zinc-400 hover:text-white transition-colors">
              {extra.length ? 'Low data' : 'Not working now'}
              <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
              <div className="flex flex-col gap-2 animate-in fade-in slide-in-from-top-2">
                {extra.map((s) => row(s, 'ok'))}
                {groups.down.map((s) => row(s, 'down'))}
              </div>
            )}
          </>
        )}
      </section>

      {choices && choices.quality.length > 1 && (
        <section className="flex flex-col gap-2">
          {heading('Quality', <Gauge className="w-4 h-4" />)}
          <div className="flex flex-wrap gap-2">
            {choices.quality.map((q) => (
              <button key={q.id} onClick={() => choices.pickQuality(q.id)} aria-pressed={q.id === choices.qualityOn} tabIndex={0} data-tv-focusable
                className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${q.id === choices.qualityOn ? 'bg-white text-zinc-950' : 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.13]'}`}>{q.label}</button>
            ))}
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          {heading('Also on now')}
          {others.map((o) => (
            <button key={o.id} onClick={o.open} tabIndex={0} data-tv-focusable className="flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left bg-white/[0.04] hover:bg-white/[0.09] transition-colors">
              <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">{o.title}</span>
                <span className="block truncate text-xs text-zinc-400">{o.detail}</span>
              </span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

/** Over a feed until its picture moves: the match, not a black box. Touches go through it to the player. */
export function MatchCover({ poster, crests, title, line }: { poster?: string; crests?: ReactNode; title: string; line: string }) {
  return (
    <div aria-live="polite" className="match-cover absolute inset-0 z-[2] pointer-events-none overflow-hidden bg-zinc-950 grid place-items-center animate-in fade-in">
      {poster && <img src={poster} alt="" className="match-cover-art absolute inset-0 w-full h-full object-cover opacity-30" />}
      <div aria-hidden className="absolute inset-0" style={{ background: 'radial-gradient(70% 80% at 50% 45%, rgba(9,9,11,.35), rgba(9,9,11,.92))' }} />
      <div className="relative flex flex-col items-center gap-3 md:gap-5 px-6 text-center">
        {crests && <div className="match-cover-crests">{crests}</div>}
        <p className="text-white font-display font-bold text-base md:text-2xl leading-tight line-clamp-2">{title}</p>
        <span className="block w-36 md:w-52 h-1 rounded-full bg-white/15 overflow-hidden"><span className="sports-load block h-full w-1/3 rounded-full bg-amber-400" /></span>
        <p className="text-xs md:text-sm text-zinc-300">{line}</p>
      </div>
    </div>
  );
}
