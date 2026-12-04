import { t } from '../i18n';
import type { ReactNode } from 'react';
import { MediaItem } from '../services/tmdb';
import { memo, startTransition, useRef, useState, Fragment } from 'react';
import PosterCard from './PosterCard';
// As many posters as fit across the window, and two more: fetched at once, the rest as
// the row is scrolled (six on a phone, 13 on a 1366 px laptop, 17 on a TV).
const EAGER = typeof window !== 'undefined' ? Math.max(6, Math.ceil(window.innerWidth / 130) + 2) : 6;
import { RailHeader } from './ui/Lux';
import { useRail } from '../hooks/useRail';
import { isTelevision } from '../tv/spatialNavigation';
import { whenRemoteRests } from '../tv/restful';

/** On a TV a row starts with the posters that fit and a few more; the rest are made once the
 *  remote is in the row. A home page was 200 posters built to show 18. */
const TV = isTelevision();
const FIRST = typeof window !== 'undefined' ? Math.ceil(window.innerWidth / 200) + 2 : 12;

interface MediaRowProps {
  title: string;
  items: MediaItem[];
  onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void;
  defaultType?: 'movie' | 'tv';
  isLoading?: boolean;
  /** Small tracked label over the title ("Because you watched"). */
  kicker?: ReactNode;
  /** No side padding: the row sits inside a panel that already has it. */
  bare?: boolean;
}

function MediaRow({ title, items, onPlay, defaultType = 'movie', isLoading = false, kicker, bare = false }: MediaRowProps) {
  const rail = useRail([items]);
  const [whole, setWhole] = useState(!TV);
  const entering = useRef(false);
  const enter = () => {
    if (whole || entering.current) return;
    entering.current = true;
    whenRemoteRests(() => startTransition(() => setWhole(true)));
  };
  const pad = bare ? '' : 'px-4 md:px-12';

  if (isLoading) {
    return (
      <div className={`${pad} py-6 relative`}>
        <RailHeader title={t(title)} kicker={kicker} />
        <div className="flex overflow-x-hidden gap-2.5 md:gap-3 lg:gap-3.5 xl:gap-4 pb-4">
          {[...Array(8)].map((_, i) => (
            <div
              key={i}
              className="skeleton flex-none w-[120px] md:w-[140px] lg:w-[160px] xl:w-[180px] aspect-[2/3] rounded-lg border border-white/5"
            />
          ))}
        </div>
      </div>
    );
  }

  if (!items || items.length === 0) return null;

  return (
    <div className={`tv-row ${pad} py-6 relative`}>
      <RailHeader
        title={t(title)} kicker={kicker} count={items.length}
        canPrev={rail.canPrev} canNext={rail.canNext} onPrev={rail.prev} onNext={rail.next}
      />
      <div
        ref={rail.ref}
        onFocusCapture={(e) => {
          if (whole) return;
          // Near the end of what is there: the rest now, not in the next pause.
          const n = e.currentTarget.children.length, at = Array.prototype.indexOf.call(e.currentTarget.children, (e.target as HTMLElement).closest('.poster-card'));
          if (at >= n - 4) setWhole(true); else enter();
        }}
        className="flex overflow-x-auto gap-2.5 md:gap-3 lg:gap-3.5 xl:gap-4 pt-1 pb-6 scrollbar-hide snap-x scroll-smooth"
      >
        {(whole ? items : items.slice(0, FIRST)).map((item, i) => {
          const type = item.media_type || defaultType;
          return (
            <Fragment key={`${type}-${item.id}`}>
              {/* The first posters of a row are on screen or one swipe away: fetched at once. */}
              <PosterCard item={item} type={type} eager={i < EAGER} onPlay={() => onPlay(item.id, type, true)} />
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/** Drawn again only when its own titles change, not whenever Home is. */
export default memo(MediaRow);
