import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Play, Plus, Star, Volume2, VolumeX } from 'lucide-react';
import { fetchMediaDetails, getImageUrl, type MediaItem } from '../services/tmdb';
import { openPlayer, usePlayerOpen } from '../services/playerStore';
import { isDataSaver } from '../services/dataSaver';
import { useMyList } from '../hooks/useMyList';
import { isTelevision } from '../tv/spatialNavigation';
import {
  LEAVE_GRACE_MS, OPEN_MS, cardWidth, TRAILER_MS, isPlayingMessage, pickTrailer, placeCard, previewAllowed, trailerAllowed, trailerSrc,
} from '../services/hoverPreviewCore';

/**
 * The hover preview on posters, as on Netflix (services/hoverPreviewCore has the
 * rules and timings). One card for the whole app: PosterCard reports the mouse
 * resting on and leaving a poster; this grows the card over it, then plays the
 * trailer, muted, once it is actually playing (until then the picture shows, so
 * a slow or refused video never shows a black box or YouTube's own screens).
 */

interface Target { el: HTMLElement; item: MediaItem; type: 'movie' | 'tv'; onInfo: () => void }

let target: Target | null = null;
let opened: Target | null = null;
let openTimer = 0, leaveTimer = 0;
let restedAt = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const snapshot = () => opened;

const canHover = () => typeof window !== 'undefined' && !!window.matchMedia
  && previewAllowed({ tv: isTelevision(), hover: window.matchMedia('(hover: hover) and (pointer: fine)').matches });

/** The mouse has come to rest on a poster. */
export function hoverEnter(el: HTMLElement, item: MediaItem, type: 'movie' | 'tv', onInfo: () => void): void {
  if (!canHover()) return;
  window.clearTimeout(leaveTimer);
  if (opened && opened.el === el) return; // back from the card onto its own poster
  window.clearTimeout(openTimer);
  target = { el, item, type, onInfo };
  restedAt = performance.now();
  // Moving from one open card's poster to the next: the new card opens at once, as on Netflix.
  const wait = opened ? 0 : OPEN_MS;
  openTimer = window.setTimeout(() => { if (target && target.el === el) { opened = target; emit(); } }, wait);
}

/**
 * What a title card spreads on its element to get the hover preview: the shared
 * poster, the Top 10's numbered cards, an actor's films (owner, 2026-12-10: it
 * did not work on the Top 10, which draws its own cards). Mouse only; nothing on a TV.
 */
const TV_HERE = typeof window !== 'undefined' && isTelevision();
export function hoverHandlers(item: MediaItem, type: 'movie' | 'tv', onInfo: () => void) {
  if (TV_HERE) return {};
  return {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => { if (e.pointerType === 'mouse') hoverEnter(e.currentTarget, item, type, onInfo); },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => { if (e.pointerType === 'mouse') hoverLeave(); },
  };
}

/** The mouse has left a poster (or the card). */
export function hoverLeave(): void {
  window.clearTimeout(openTimer);
  window.clearTimeout(leaveTimer);
  leaveTimer = window.setTimeout(() => { target = null; if (opened) { opened = null; emit(); } }, LEAVE_GRACE_MS);
}
const keep = () => window.clearTimeout(leaveTimer);
export function closeHoverPreview(): void {
  window.clearTimeout(openTimer); window.clearTimeout(leaveTimer);
  target = null;
  if (opened) { opened = null; emit(); }
}

// Muted to start, as Netflix's are; unmuting holds for the visit.
let soundOn = false;

export default function HoverPreview() {
  const t = useSyncExternalStore(subscribe, snapshot, () => null);
  const playerOpen = usePlayerOpen();
  // Anything that moves the page or takes the viewer elsewhere closes it.
  useEffect(() => {
    if (!t) return;
    const close = () => closeHoverPreview();
    const onVis = () => { if (document.visibilityState !== 'visible') close(); };
    window.addEventListener('scroll', close, { capture: true, passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', close, true);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', close, true);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [t]);
  useEffect(() => { if (playerOpen) closeHoverPreview(); }, [playerOpen]);
  if (!t || playerOpen || typeof document === 'undefined' || !t.el.isConnected) return null;
  return createPortal(<Card key={`${t.type}-${t.item.id}`} t={t} />, document.body);
}

function Card({ t }: { t: Target }) {
  const { item, type } = t;
  const [box] = useState(() => {
    const r = t.el.getBoundingClientRect();
    // The page area beside the sidebar: the card never covers the menu.
    const main = (t.el.closest('main') as HTMLElement | null)?.getBoundingClientRect();
    return { ...placeCard({ left: r.left, top: r.top, width: r.width, height: r.height }, window.innerWidth, window.innerHeight, main ? { left: main.left, right: main.right } : undefined), scale: Math.min(1, r.width / Math.max(1, cardWidth(r.width, window.innerWidth))) };
  });
  const [grown, setGrown] = useState(false);
  const [details, setDetails] = useState<Awaited<ReturnType<typeof fetchMediaDetails>> | null>(null);
  const [trailer, setTrailer] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState(soundOn);
  const frame = useRef<HTMLIFrameElement>(null);
  const { myList, toggleMyList } = useMyList();
  const inList = myList.some((m) => m.id === item.id);

  useEffect(() => { const id = requestAnimationFrame(() => setGrown(true)); return () => cancelAnimationFrame(id); }, []);

  // What it is, and its trailer; the trailer is asked for once the mouse has rested two seconds.
  useEffect(() => {
    let live = true, timer = 0;
    fetchMediaDetails(item.id, type).then((d) => {
      if (!live) return;
      setDetails(d);
      const key = pickTrailer(d?.videos?.results as never);
      const ok = trailerAllowed({
        dataSaver: isDataSaver(),
        reduceMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
        lowGfx: document.documentElement.classList.contains('low-gfx'),
      });
      if (!key || !ok) return;
      timer = window.setTimeout(() => { if (live) setTrailer(key); }, Math.max(0, TRAILER_MS - (performance.now() - restedAt)));
    }).catch(() => { /* the picture and title stay */ });
    return () => { live = false; window.clearTimeout(timer); };
  }, [item.id, type]);

  // The trailer shows only once YouTube says it is playing.
  useEffect(() => {
    if (!trailer) return;
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (isPlayingMessage(e.data)) setPlaying(true);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [trailer]);
  const listen = () => {
    try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'sahrae-hover', channel: 'widget' }), '*'); } catch { /* no word: the picture stays */ }
    if (soundOn) command('unMute');
  };
  const command = (func: string) => {
    try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*'); } catch { /* gone */ }
  };
  const toggleSound = () => {
    soundOn = !sound;
    setSound(soundOn);
    command(soundOn ? 'unMute' : 'mute');
    // Sound from the trailer quiets the music, as a film does.
    if (soundOn) window.dispatchEvent(new CustomEvent('sahrae:audioclaim', { detail: 'video' }));
  };

  const title = item.title || item.name || '';
  const year = (item.release_date || item.first_air_date || '').slice(0, 4);
  const rating = details?.vote_average ?? item.vote_average;
  const runtime = details?.runtime || (details?.episode_run_time?.[0] ?? 0);
  const seasons = (details?.seasons || []).filter((s) => s.season_number > 0).length;
  const genres = (details?.genres || []).slice(0, 3).map((g) => g.name);
  const play = () => { closeHoverPreview(); openPlayer({ mediaId: item.id, mediaType: type, startInInfo: false }); };
  const info = () => { closeHoverPreview(); t.onInfo(); };
  const list = () => {
    toggleMyList({ ...item, media_type: type });
    // Every other list on the page reads it again.
    setTimeout(() => window.dispatchEvent(new Event('sahrae:mylist')), 0);
  };

  return (
    <div role="dialog" aria-label={title} data-hover-preview
      onPointerEnter={keep} onPointerLeave={hoverLeave}
      style={{
        position: 'fixed', left: box.left, top: box.top, width: box.width,
        transformOrigin: `${box.originX}px ${box.originY}px`,
        transform: grown ? 'scale(1)' : `scale(${box.scale})`, opacity: grown ? 1 : 0,
      }}
      className="dark z-[70] rounded-xl overflow-hidden bg-zinc-900 text-white shadow-[0_24px_60px_rgba(0,0,0,0.7)] ring-1 ring-white/10 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]">
      <button type="button" onClick={info} aria-label={`More about ${title}`} className="relative block w-full aspect-video bg-black overflow-hidden cursor-pointer">
        <img src={getImageUrl(item.backdrop_path || item.poster_path, 'w780')} alt="" decoding="async"
          className="absolute inset-0 w-full h-full object-cover" />
        {trailer && (
          // A little larger than the card, so YouTube's title bar and corners fall outside it.
          <iframe ref={frame} src={trailerSrc(trailer)} title={`${title} trailer`} tabIndex={-1} onLoad={listen}
            allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin"
            className={`absolute left-1/2 top-1/2 w-[120%] h-[120%] -translate-x-1/2 -translate-y-1/2 pointer-events-none border-0 transition-opacity duration-500 ${playing ? 'opacity-100' : 'opacity-0'}`} />
        )}
        <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-zinc-900 to-transparent pointer-events-none" />
        <span className="absolute left-3 bottom-2 right-12 text-left text-base font-black leading-tight drop-shadow line-clamp-2">{title}</span>
      </button>
      {playing && (
        <button type="button" onClick={toggleSound} aria-label={sound ? 'Mute trailer' : 'Turn trailer sound on'} title={sound ? 'Mute' : 'Sound on'}
          className="absolute right-3 grid place-items-center w-8 h-8 rounded-full ring-1 ring-white/40 bg-black/40 hover:bg-black/60"
          style={{ top: Math.round((box.width * 9) / 16) - 40 }}>
          {sound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
      )}
      <div className="px-3 pt-2.5 pb-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={play} aria-label={`Play ${title}`} title="Play"
            className="grid place-items-center w-9 h-9 rounded-full bg-white text-black hover:bg-white/85"><Play className="w-4 h-4 fill-current ml-0.5" /></button>
          <button type="button" onClick={list} aria-label={inList ? 'Remove from My List' : 'Add to My List'} title={inList ? 'Remove from My List' : 'My List'}
            className="grid place-items-center w-9 h-9 rounded-full ring-1 ring-white/40 hover:ring-white">{inList ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}</button>
          <button type="button" onClick={info} aria-label="More info" title="More info"
            className="ml-auto grid place-items-center w-9 h-9 rounded-full ring-1 ring-white/40 hover:ring-white"><ChevronDown className="w-4 h-4" /></button>
        </div>
        <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-zinc-300">
          {typeof rating === 'number' && rating > 0 && <span className="flex items-center gap-1 text-amber-300 font-semibold"><Star className="w-3.5 h-3.5 fill-current" />{rating.toFixed(1)}</span>}
          {year && <span>{year}</span>}
          {type === 'tv' && seasons ? <span>{seasons} {seasons === 1 ? 'season' : 'seasons'}</span> : runtime ? <span>{Math.floor(runtime / 60) ? `${Math.floor(runtime / 60)}h ` : ''}{runtime % 60}m</span> : null}
          <span className="px-1.5 rounded border border-white/30 text-[11px] leading-5">{type === 'tv' ? 'SERIES' : 'FILM'}</span>
        </p>
        {genres.length > 0 && <p className="mt-1.5 text-[13px] text-white/90 truncate">{genres.join(' • ')}</p>}
      </div>
    </div>
  );
}

