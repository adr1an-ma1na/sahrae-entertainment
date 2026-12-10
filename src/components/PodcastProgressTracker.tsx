import { useEffect, useRef } from 'react';
import { useMusic, useMusicPosition } from '../hooks/useMusic';
import { savePodcastProgress } from '../services/podcasts';
import type { Track } from '../services/ytmusic';
import { audioEpisodeFor } from '../services/episodeVideoFind';
import { activeBook, bookIdFromSource, keepPlace } from '../services/audiobooks';

/**
 * Invisible, always-mounted. While a PODCAST episode plays (from any queue: the
 * Podcasts page, Play all new, the video shelf, Downloads, History),
 * persist its position — throttled to once per 10s of playback, plus a guaranteed
 * flush on pause, tab-hide and before-unload. Reads context only (no playback
 * logic). useMusic positions are seconds → stored as ms.
 */
// A podcast episode, not an audiobook chapter (those keep their place by book, below).
const isEpisode = (t: Track) => !t.id.startsWith('ab:') && (!!t.isPodcast || t.id.startsWith('pod:') || !!t.feedUrl);

export default function PodcastProgressTracker() {
  const { current, duration, queueSource, isPlaying } = useMusic();
  const position = useMusicPosition();
  const last = useRef(0);
  const live = useRef({ current, position, duration, queueSource });
  live.current = { current, position, duration, queueSource };

  const flush = () => {
    const c = live.current;
    if (c.current && isEpisode(c.current) && c.position > 2) {
      // A watched episode keeps its place under the episode's own id (episodeId), so
      // Listen and Watch share one place and one row in Continue listening.
      const ep = c.current.episodeId ? (audioEpisodeFor(c.current) || { ...c.current, id: c.current.episodeId }) : c.current;
      savePodcastProgress(ep, Math.round(c.position * 1000), Math.round(c.duration * 1000));
    }
    // An audiobook: the book, the chapter and the second (services/audiobooks.ts).
    const bookId = bookIdFromSource(c.queueSource), a = activeBook();
    if (c.current && bookId && a && a.book.id === bookId && c.current.id.startsWith('ab:' + bookId + ':') && c.position > 2) {
      keepPlace(a.book, a.chapters, Number(c.current.id.split(':').pop()) || 0, c.position, c.duration);
    }
  };

  // Throttled tick (every ~10s of playback).
  useEffect(() => {
    if (!current || (!isEpisode(current) && !bookIdFromSource(queueSource)) || position <= 2) return;
    const now = Date.now();
    if (now - last.current >= 10_000) { last.current = now; flush(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, current, duration, queueSource]);

  // Flush on pause.
  useEffect(() => { if (!isPlaying) flush(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isPlaying]);

  // Flush on tab-hide / unload / unmount.
  useEffect(() => {
    const onVis = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', flush);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', flush); flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
