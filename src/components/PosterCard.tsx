import { Play, Star, Trash2 } from 'lucide-react';
import { MediaItem, getImageUrl } from '../services/tmdb';
import { usePreviewRef } from '../tv/focusPreview';
import { isTelevision } from '../tv/spatialNavigation';
import { hoverEnter, hoverLeave } from './HoverPreview';

/** On a TV the gold ring and the large preview say which poster the remote is on. The
 *  poster itself stays still: growing, tilting and shading each one as the remote passed
 *  was redrawn every frame, the larger part of the lag (measured 2026-12-04). */
const TV = isTelevision();

/**
 * Single shared movie/series poster card — used by every shelf and grid (Home,
 * Movies, Series, Search, My List) so sizing is consistent everywhere.
 * 2:3 poster, title + year BELOW the art. Responsive widths:
 *   mobile 120 · tablet 140 · laptop 160 · TV 180  (px)
 */
export default function PosterCard({ item, type, onPlay, onRemove, eager = false }: {
  item: MediaItem;
  type: 'movie' | 'tv';
  onPlay: () => void;
  onRemove?: () => void;
  /** The first posters of a row: fetched at once, not when scrolled to. */
  eager?: boolean;
}) {
  const year = (item.release_date || item.first_air_date || '').slice(0, 4);
  const previewRef = usePreviewRef(item, type);
  return (
    <div
      ref={previewRef}
      tabIndex={0}
      data-tv-focusable
      data-tv-preview
      data-media-type={type}
      role="button"
      aria-label={item.title || item.name}
      onClick={onPlay}
      // Resting the mouse on a poster grows it into a preview with the trailer, as on Netflix (HoverPreview).
      onPointerEnter={TV ? undefined : (e) => { if (e.pointerType === 'mouse') hoverEnter(e.currentTarget, item, type, onPlay); }}
      onPointerLeave={TV ? undefined : (e) => { if (e.pointerType === 'mouse') hoverLeave(); }}
      className="poster-card group flex-none w-[120px] md:w-[140px] lg:w-[160px] xl:w-[180px] snap-start cursor-pointer focus:outline-none"
    >
      {/* Lift + shadow, not just scale: a card that rises off the page reads as
          physical, and the shadow separates it from the poster behind it in a
          dense rail. The easing matches the app's --ease-premium curve. */}
      <div className="relative w-full aspect-[2/3] rounded-lg overflow-hidden bg-zinc-900 border border-white/10 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06] group-hover:-translate-y-1 group-hover:border-amber-400/60 group-hover:shadow-[0_18px_38px_rgba(0,0,0,0.6)] group-focus-visible:scale-[1.06] group-focus-visible:-translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-amber-400">
        {/* Never a blank card: the title holds the place until the picture is in. */}
        <span aria-hidden="true" className="poster-card-ph">{item.title || item.name}</span>
        <img
          src={getImageUrl(item.poster_path)}
          alt={item.title || item.name}
          // Fade in once decoded. Posters used to pop in one by one as they
          // arrived, which makes a scrolling rail feel jumpy.
          // Quick (150 ms, was half a second), and at once when it is already here: the slow
          // fade read as waiting for posters while scrolling (owner, 2026-11-19).
          className="relative w-full h-full object-cover opacity-0 transition-opacity duration-150"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          ref={(el) => { if (el && el.complete && el.naturalWidth > 0) el.style.opacity = '1'; }}
          onLoad={(e) => { (e.currentTarget as HTMLImageElement).style.opacity = '1'; }}
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.opacity = '1'; }}
        />
        {item.vote_average ? (
          <div className="poster-card-rating absolute top-1.5 right-1.5 bg-black/60 backdrop-blur-md px-1.5 py-0.5 rounded text-[9px] font-bold text-amber-400 border border-white/10 flex items-center gap-0.5">
            <Star className="w-2.5 h-2.5 fill-current" /><span>{item.vote_average.toFixed(1)}</span>
          </div>
        ) : null}
        {onRemove && (
          <button
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            className="absolute top-1.5 left-1.5 z-10 p-1.5 bg-black/70 hover:bg-red-500 text-white rounded-full transition-colors border border-white/10"
            title="Remove" aria-label="Remove"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        )}
        {/* A gradient from the foot of the card rather than a flat wash — it
            keeps the artwork readable while still seating the play button. */}
        {!TV && <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-300 flex items-center justify-center">
          <span className="btn-gold w-9 h-9 rounded-full flex items-center justify-center shadow-lg scale-90 group-hover:scale-100 group-focus-visible:scale-100 transition-transform duration-300"><Play className="w-4 h-4 fill-current ml-0.5" /></span>
        </div>}
      </div>
      <p className="poster-card-title mt-1.5 text-[13px] font-semibold text-white truncate leading-tight group-hover:text-amber-300 transition-colors">{item.title || item.name}</p>
      {year ? <p className="poster-card-year text-[11px] text-zinc-400 truncate">{year}</p> : null}
    </div>
  );
}
