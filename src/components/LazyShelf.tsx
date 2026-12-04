import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react';
import MediaRow from './MediaRow';
import { RailHeader } from './ui/Lux';
import { discoverWith, type MediaItem } from '../services/tmdb';
import { whenRemoteRests } from '../tv/restful';
import { isTelevision } from '../tv/spatialNavigation';

/** On a TV every row is made ready in the pauses after the page opens, top to bottom, so none
 *  is built as the remote reaches it. A phone still waits until a row is near. */
const TV = isTelevision();

// One session's answers, so switching between Movies and Series does not refetch.
const cache = new Map<string, MediaItem[]>();

/**
 * A shelf that asks TMDB for its titles only when it comes near the screen.
 * The Movies and Series pages carry a dozen shelves; loading them all up front
 * would cost a phone a dozen requests and their posters for rows never seen.
 */
export default function LazyShelf({ type, title, kicker, params, onPlay }: {
  type: 'movie' | 'tv';
  title: string;
  kicker?: ReactNode;
  params: Record<string, string>;
  onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void;
}) {
  const key = `${type}:${JSON.stringify(params)}`;
  const [items, setItems] = useState<MediaItem[] | null>(() => cache.get(key) ?? null);
  const [near, setNear] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (items || near) return;
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) { setNear(true); return; }
    if (TV) return whenRemoteRests(() => setNear(true));
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '1800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [items, near]);

  useEffect(() => {
    if (!near || items) return;
    let live = true;
    let cancel = () => {};
    // Drawn once the remote has stopped, and in slices: never a row built under a moving one.
    const show = (got: MediaItem[]) => { if (live) cancel = whenRemoteRests(() => startTransition(() => setItems(got))); };
    discoverWith(type, params)
      .then((r) => { const got = r.filter((x) => x.poster_path); cache.set(key, got); show(got); })
      .catch(() => show([]));
    return () => { live = false; cancel(); };
    // key captures type and params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, key]);

  // A row not made yet is a title and its space: eight shimmering cards a row was 88 of them.
  if (TV && !items) return <div className="tv-row px-4 md:px-12 py-6 h-[420px]"><RailHeader title={title} kicker={kicker} /></div>;
  // A shelf with nothing in it steps aside rather than leaving a gap.
  if (items && items.length === 0) return null;
  return (
    <div ref={ref} className={items ? '' : 'min-h-[300px]'}>
      <MediaRow kicker={kicker} title={title} items={items || []} onPlay={onPlay} defaultType={type} isLoading={!items} />
    </div>
  );
}
