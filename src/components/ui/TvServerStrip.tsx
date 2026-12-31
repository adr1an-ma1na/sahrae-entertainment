import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Server, Gauge, Volume2, Subtitles, Sparkles } from 'lucide-react';
import { setTvBackHandler, tvFocus } from '../../tv/spatialNavigation';
import { isOriginal, honestQuality, type Choice, type PlayerChoices } from '../../services/playerChoices';
import { SHIFTS, shiftLabel, type SubSize } from '../../services/trackPrefs';
import { SHARP_LABELS, type SharpLevel, type SharpWhy } from '../../services/sharpen';

/**
 * How long the strip stays with nothing pressed. It was 7 s and sat over the film
 * (owner, 2026-12-10: the server controls should disappear immediately).
 */
export const STRIP_IDLE_MS = 3000;

/**
 * On a TV, pressing Up at the top of a playing match or film brings the servers
 * across the top of the picture (owner, 2026-11-08). Left and right move along
 * them, OK switches, Down or Back puts them away, and they leave by themselves.
 * Any pick (a server, quality, sound, subtitles, boost, picture) puts them away at
 * once, back to the film (owner, 2026-12-10).
 */
export function useTvServerStrip(enabled: boolean, picture: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;
  const timer = useRef(0);

  const close = () => {
    window.clearTimeout(timer.current);
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    // Sahrae's own player has no frame to point at: the picture it draws takes the focus.
    const p = picture.current || document.querySelector<HTMLElement>('[data-tv-layer] [data-tv-noring][data-tv-focusable]');
    if (p) tvFocus(p);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const poke = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => closeRef.current(), STRIP_IDLE_MS);
  };

  useEffect(() => {
    if (!enabled) { closeRef.current(); return; }
    const onEdge = (e: Event) => {
      const side = (e as CustomEvent<string>).detail;
      if (side === 'up' && !openRef.current) { e.preventDefault(); setOpen(true); poke(); }
      else if (side === 'up' && openRef.current) { e.preventDefault(); poke(); }
      else if (side === 'down' && openRef.current) { e.preventDefault(); closeRef.current(); }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!openRef.current) return;
      // The page's navigation has already moved by now. Down through the rows
      // stays open; off the last one lands outside them and puts them away.
      if (e.key === 'ArrowDown' && !document.activeElement?.closest('[data-strip-row]')) closeRef.current();
      else poke();
    };
    // A stream's own page can take focus when it loads, and then the remote's
    // arrows go to it and Up never reaches Sahrae. The picture keeps the focus.
    const onBlur = () => setTimeout(() => {
      const p = picture.current, a = document.activeElement;
      if (p && a?.tagName === 'IFRAME' && p.contains(a) && !document.documentElement.classList.contains('tv-pointer')) tvFocus(p);
    }, 0);
    window.addEventListener('sahrae:tv-edge', onEdge);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('sahrae:tv-edge', onEdge);
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer.current);
    };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back closes the strip before it closes the player.
  useEffect(() => {
    if (!open) return;
    setTvBackHandler(() => { closeRef.current(); return true; });
    return () => setTvBackHandler(null);
  }, [open]);

  return { open, close };
}

export interface StripServer { id: string; label: string; detail?: string; down?: boolean }

const chip = 'shrink-0 h-12 px-5 rounded-full text-base font-bold flex items-center gap-2';

function ChoiceRow({ title, icon, items, on, onPick, onDone, min = 2 }: { title: string; icon: ReactNode; items: Choice[]; on: number; onPick: (id: number) => void; onDone?: () => void; min?: number }) {
  if (items.length < min) return null;
  return (
    <div data-strip-row className="mt-2">
      <p className="flex items-center gap-2 mb-1 text-xs font-bold uppercase tracking-[0.2em] text-zinc-300">{icon} {title}</p>
      <div className="flex items-center gap-3 overflow-x-auto scrollbar-hide py-2 px-1">
        {items.map((c) => (
          <button key={c.id} type="button" onClick={() => { onPick(c.id); onDone?.(); }} tabIndex={0} data-tv-focusable aria-pressed={c.id === on}
            className={`${chip} ${c.id === on ? 'bg-amber-400 text-amber-950' : 'bg-white/15 text-white'}`}>{c.label}</button>
        ))}
      </div>
    </div>
  );
}

export function TvServerStrip({ servers, active, onPick, onFocusServer, onDone, choices, original, subSize, onSubs, onAudio, onSize, subShift = 0, onShift, boost, picture, qualityNote, subsNote, others, children }: {
  servers: StripServer[];
  /** Index in `servers` of the one playing. */
  active: number;
  onPick: (i: number) => void;
  /** Puts the strip away: called after any choice is picked. */
  onDone?: () => void;
  /** The remote has moved onto this server. */
  onFocusServer?: (i: number) => void;
  /** The quality, sound and subtitles the playing server offers. */
  choices?: PlayerChoices | null;
  /** The title's original language (TMDB), to mark that sound track. */
  original?: string | null;
  subSize?: SubSize;
  /** Picks that are remembered for the next episode (PlayerModal); the plain choice otherwise. */
  onSubs?: (id: number) => void;
  onAudio?: (id: number) => void;
  onSize?: (size: SubSize) => void;
  /** Subtitles moved earlier or later, in tenths of a second. */
  subShift?: number;
  onShift?: (tenths: number) => void;
  /**
   * Volume boost, here as well as on the player's bar (owner, 2026-11-21: Up on the
   * remote should bring the boost and the subtitles with the servers). 1 is normal.
   */
  boost?: { value: number; ok: boolean | null; onPick: (g: number) => void };
  /**
   * Picture sharpening (services/sharpen, owner 2026-12-09). `note`: why it is off now,
   * 'slow' (this box dropped frames, so it stepped down) or 'hd' (over 720p, left as it is).
   */
  picture?: { value: SharpLevel; note: SharpWhy | null; onPick: (l: SharpLevel) => void };
  /** Said in the Quality row when there is no size to pick (services/playerChoices.qualityNote). */
  qualityNote?: string;
  /** Said in the Subtitles row when the server lists none (Sahrae reaches the player but found none). */
  subsNote?: string;
  /** Live Sports: the other matches on now, to change match without leaving the picture. */
  others?: { id: string; title: string; open: () => void }[];
  /** Anything else offered on the strip, after the servers. */
  children?: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]') || row.current?.querySelector<HTMLElement>('button');
    const id = requestAnimationFrame(() => { if (chip) tvFocus(chip); });
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div data-tv-strip className="dark absolute inset-x-0 top-0 z-40 px-8 pt-6 pb-12 bg-gradient-to-b from-black/95 via-black/75 to-transparent animate-in fade-in slide-in-from-top-2 duration-200">
      <div data-strip-row>
      <p className="flex items-center gap-2 mb-1 text-xs font-bold uppercase tracking-[0.2em] text-zinc-300"><Server className="w-4 h-4" /> Servers</p>
      <div ref={row} className="flex items-center gap-3 overflow-x-auto scrollbar-hide py-2 px-1">
        {servers.map((s, i) => (
          <button key={s.id} type="button" onClick={() => onPick(i)} onFocus={() => onFocusServer?.(i)} tabIndex={0} data-tv-focusable aria-pressed={i === active}
            className={`${chip} ${i === active ? 'bg-amber-400 text-amber-950' : s.down ? 'bg-white/5 text-zinc-500' : 'bg-white/15 text-white'}`}>
            {s.label}
            {s.detail && <span className="text-xs font-semibold opacity-75">{s.detail}</span>}
            {s.down && <span className="text-xs font-semibold opacity-75">not working</span>}
          </button>
        ))}
        {children}
      </div>
      </div>
      {others && others.length > 0 && (
        <div data-strip-row className="mt-2">
          <p className="flex items-center gap-2 mb-1 text-xs font-bold uppercase tracking-[0.2em] text-zinc-300">Also on now</p>
          <div className="flex items-center gap-3 overflow-x-auto scrollbar-hide py-2 px-1">
            {others.map((o) => <button key={o.id} type="button" onClick={() => { onDone?.(); o.open(); }} tabIndex={0} data-tv-focusable className={`${chip} bg-white/15 text-white`}><span className="w-2 h-2 rounded-full bg-red-500" />{o.title}</button>)}
          </div>
        </div>
      )}
      {choices && <ChoiceRow title={choices.real ? `Quality · now ${honestQuality(choices).label}` : "Quality"} icon={<Gauge className="w-4 h-4" />} items={choices.quality} on={choices.qualityOn} onPick={choices.pickQuality} onDone={onDone} />}
      {qualityNote && !(choices && choices.quality.length > 1) && (
        <div className="mt-2">
          <p className="flex items-center gap-2 mb-1 text-xs font-bold uppercase tracking-[0.2em] text-zinc-300"><Gauge className="w-4 h-4" /> Quality</p>
          <p className="py-2 px-1 text-base text-zinc-300">{qualityNote}</p>
        </div>
      )}
      {choices && <ChoiceRow title="Sound" icon={<Volume2 className="w-4 h-4" />}
        items={choices.audio.map((c) => (isOriginal(c.label, original) ? { ...c, label: `${c.label} · Original` } : c))}
        on={choices.audioOn} onPick={onAudio || choices.pickAudio} onDone={onDone} />}
      {choices && choices.subs.length > 0 && (
        <ChoiceRow title="Subtitles" icon={<Subtitles className="w-4 h-4" />} min={1}
          items={[{ id: -1, label: 'Off' }, ...choices.subs]} on={choices.subsOn} onPick={onSubs || choices.pickSubs} onDone={onDone} />
      )}
      {subsNote && !(choices && choices.subs.length > 0) && (
        <div className="mt-2">
          <p className="flex items-center gap-2 mb-1 text-xs font-bold uppercase tracking-[0.2em] text-zinc-300"><Subtitles className="w-4 h-4" /> Subtitles</p>
          <p className="py-2 px-1 text-base text-zinc-300">{subsNote}</p>
        </div>
      )}
      {boost && (
        <ChoiceRow title={boost.ok === false ? "Volume boost · this server's sound cannot be boosted" : 'Volume boost'} icon={<Volume2 className="w-4 h-4" />} min={1}
          items={[1, 1.5, 2, 3].map((g) => ({ id: Math.round(g * 100), label: g === 1 ? 'Normal' : `${g * 100}%` }))}
          on={Math.round(boost.value * 100)} onPick={(id) => boost.onPick(id / 100)} onDone={onDone} />
      )}
      {picture && (
        <ChoiceRow title={picture.note === 'slow' ? 'Picture · this TV box could not keep up, so it stepped down'
          : picture.note === 'hd' ? 'Picture · sharpens 720p and lower; this picture is sharper, so it is left as it is' : 'Picture · sharpens 720p and lower'} icon={<Sparkles className="w-4 h-4" />} min={1}
          items={SHARP_LABELS.map((label, id) => ({ id, label }))}
          on={picture.value} onPick={(id) => picture.onPick(id as SharpLevel)} onDone={onDone} />
      )}
      {choices && choices.subs.length > 0 && choices.subsOn >= 0 && onShift && (
        <ChoiceRow title="Subtitle timing" icon={<Subtitles className="w-4 h-4" />}
          items={SHIFTS.map((id) => ({ id, label: shiftLabel(id) }))} on={subShift} onPick={onShift} onDone={onDone} />
      )}
      {choices && choices.subs.length > 0 && choices.subsOn >= 0 && onSize && (
        <ChoiceRow title="Subtitle size" icon={<Subtitles className="w-4 h-4" />}
          items={[{ id: 0, label: 'Small' }, { id: 1, label: 'Medium' }, { id: 2, label: 'Large' }]}
          on={subSize === 'S' ? 0 : subSize === 'L' ? 2 : 1} onPick={(id) => onSize(id === 0 ? 'S' : id === 2 ? 'L' : 'M')} onDone={onDone} />
      )}
    </div>
  );
}
