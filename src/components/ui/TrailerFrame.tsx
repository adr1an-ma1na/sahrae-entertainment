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

  useEffect(() => {
    playing.current = false;
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || playing.current || !isPlayingMessage(e.data)) return;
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

  const onLoad = () => {
    try { frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'sahrae-preview', channel: 'widget' }), '*'); } catch { /* the picture stays */ }
    if (!soundRef.current) return;
    // Not started with sound by now: the browser wants a click first, so start it muted.
    window.setTimeout(() => {
      if (playing.current || !frame.current?.isConnected) return;
      send('mute');
      send('playVideo');
      onMutedFallback?.();
    }, SOUND_FALLBACK_MS);
  };

  return (
    <iframe ref={frame} src={src} title={title} tabIndex={-1} onLoad={onLoad} aria-hidden="true"
      allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin"
      className={`pointer-events-none border-0 ${className}`} />
  );
}
