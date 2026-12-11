import { Play, Trash2 } from 'lucide-react';
import { getImageUrl } from '../services/tmdb';
import { useWatchProgress } from '../hooks/useWatchProgress';
import EmptyState from './EmptyState';
import { timeLeft } from '../services/resume';

interface ContinueWatchingViewProps {
  onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean, playTrailer?: boolean, season?: number, episode?: number) => void;
  onBrowse?: () => void;
}

export default function ContinueWatchingView({ onPlay, onBrowse }: ContinueWatchingViewProps) {
  const { progress, removeProgress } = useWatchProgress();

  if (progress.length === 0) {
    return (
      <EmptyState icon={Play} illustration="continue" title="Nothing to continue yet"
        message="Movies and shows you start watching show up here, so you can pick up right where you left off."
        actionLabel={onBrowse ? 'Find something to watch' : undefined} onAction={onBrowse} />
    );
  }

  return (
    <div className="pt-32 px-4 md:px-12 pb-12 min-h-screen">
      <h2 className="text-xl md:text-2xl font-display font-bold text-white mb-6 tracking-tight">Continue Watching</h2>
      
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-3 md:gap-5">
        {progress.map((item) => (
          <div key={`${item.mediaType}-${item.mediaId}`} className="group relative rounded-xl overflow-hidden bg-zinc-900 transition-transform duration-300 hover:scale-105 hover:z-10 shadow-xl">
            <div
              role="button" tabIndex={0} data-tv-focusable
              aria-label={`Resume ${item.item?.title || item.item?.name || 'this title'}${item.mediaType === 'tv' && item.season && item.episode ? `, season ${item.season} episode ${item.episode}` : ''}`}
              className="aspect-[2/3] w-full cursor-pointer relative focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              onClick={() => onPlay(item.mediaId, item.mediaType, false, false, item.season, item.episode)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlay(item.mediaId, item.mediaType, false, false, item.season, item.episode); } }}
            >
              <img 
                src={getImageUrl(item.item?.poster_path)} 
                alt={item.item?.title || item.item?.name || 'Unknown Title'} 
                className="w-full h-full object-cover"
                loading="lazy"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent">
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-300">
                  <div className="w-12 h-12 bg-amber-500 rounded-full flex items-center justify-center transform scale-75 group-hover:scale-100 transition-transform duration-300">
                    <Play className="w-5 h-5 text-amber-950 ml-1 fill-current" />
                  </div>
                </div>
                
                <div className="absolute bottom-0 left-0 w-full p-4">
                  <p className="text-white font-bold text-sm line-clamp-1">{item.item?.title || item.item?.name || 'Unknown Title'}</p>
                  {item.mediaType === 'tv' && item.season && item.episode && (
                    <p className="text-amber-500 text-xs font-medium mt-1">
                      S{item.season} E{item.episode}
                    </p>
                  )}
                  {timeLeft(item.position, item.duration) && (
                    <p className="text-zinc-300 text-[11px] font-semibold mt-0.5">{timeLeft(item.position, item.duration)}</p>
                  )}
                </div>
              </div>
            </div>
            
            <button
              onClick={(e) => {
                e.stopPropagation();
                removeProgress(item.mediaId);
              }}
              className="absolute top-2 right-2 p-1.5 bg-black/70 hover:bg-red-500 text-white rounded-full transition-colors duration-200 z-20 shadow-lg backdrop-blur-sm border border-white/10"
              title="Remove from Continue Watching"
              aria-label="Remove from Continue Watching"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            
            {/* How far in, where the player reported its clock; nothing is drawn where it did not. */}
            {item.position && item.duration ? (
              <div className="absolute bottom-0 left-0 w-full h-1 bg-zinc-800">
                <div className="h-full bg-amber-500 rounded-r-full" style={{ width: `${Math.min(100, Math.max(2, (item.position / item.duration) * 100))}%` }}></div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
