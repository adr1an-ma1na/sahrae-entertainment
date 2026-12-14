import { useEffect, useRef, useState } from 'react';
import { isPlayingMessage, trailerSrc } from '../../services/hoverPreviewCore';

/**
 * A preview trailer (the hover card on a computer, the large preview on a TV):
 * YouTube, no controls, looping, with sound (owner, 2026-12-10: "ensure the sound
 * is always on, not on mute").
 *
 * It stays invisible until YouTube says it is playing, so a slow or refused video
 * never shows a black box or YouTube's own screens. A browser may refuse to start
 * a video with sound before the viewer has clicked anything on the site; then it
 * is started muted rather than not at all (`onMutedFallback` says so, for the
 * sound button). Its sound quiets the music, as a film does.
 *
 * YouTube's own autoplay is not to be relied on (owner, 2026-12-14: trailers did
 * not play on the TV or the phone, and only at times on the laptop; measured, the
 * player loaded and then sat unstarted). So once the player says it is ready it is
 * told to play, and told again until it does.
 */
export const SOUND_FALLBACK_MS = 3500;

export default function TrailerFrame({ videoKey, sound, title, className = '', onPlaying, onMutedFallback }: {
  videoKey: string;
  sound: boolean;
  title: string;
  className?: string;
  onPlaying: () => void;
  onMutedFallback?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // Set once: the sound button talks to the player, it never reloads it.
  const [src] = useState(() => trailerSrc(videoKey, sound));
  const playing = useRef(false);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const send = (func: string, args: unknown[] = []) => {
    try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*'); } catch { /* gone */ }
  };

  const ready = useRef(false);
  useEffect(() => {
    playing.current = false;
    ready.current = false;
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || playing.current) return;
      if (!ready.current && typeof e.data === 'string' && e.data.includes('"onReady"')) { ready.current = true; startNudging(); }
      if (!isPlayingMessage(e.data)) return;
      playing.current = true;
      if (soundRef.current) window.dispatchEvent(new CustomEvent('sahrae:audioclaim', { detail: 'video' }));
      onPlaying();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [videoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The sound button after it has started.
  useEffect(() => {
    if (!playing.current) return;
    send(sound ? 'unMute' : 'mute');
    if (sound) window.dispatchEvent(new CustomEvent('sahrae:audioclaim', { detail: 'video' }));
  }, [sound]);

  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(() => { if (!playing.current && frame.current?.isConnected) f(); }, ms)); };
  // Ready but not playing: asked to play, then again; with sound refused, it starts muted.
  const startNudging = () => {
    for (const ms of [250, 1200, 2400]) later(ms, () => send('playVideo'));
    later(SOUND_FALLBACK_MS, () => {
      if (soundRef.current) { send('mute'); onMutedFallback?.(); }
      send('playVideo');
    });
    for (const ms of [SOUND_FALLBACK_MS + 1500, SOUND_FALLBACK_MS + 3500]) later(ms, () => send('playVideo'));
  };

  const onLoad = () => {
    // The player answers only once it is listening; it may not be ready for the first word.
    const listen = () => { try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'sahrae-preview', channel: 'widget' }), '*'); } catch { /* the picture stays */ } };
    listen();
    for (const ms of [400, 1000, 2000, 3500]) later(ms, () => { if (!ready.current) listen(); });
    // Never said it was ready: asked to play all the same.
    later(SOUND_FALLBACK_MS + 1000, () => { if (!ready.current) startNudging(); });
  };

  return (
    <iframe ref={frame} src={src} title={title} tabIndex={-1} onLoad={onLoad} aria-hidden="true"
      allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin"
      className={`pointer-events-none border-0 ${className}`} />
  );
}
