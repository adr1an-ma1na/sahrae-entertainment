import { Heart, History, Download, Music2, MonitorSmartphone, Settings, ChevronRight, Repeat2, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { t as tr } from '../i18n';
import { useAuth } from '../hooks/useAuth';
import { haptics } from '../services/haptics';
import { openMusicAt } from '../services/phoneNavCore';
import type { MediaItem } from '../services/tmdb';
import ContinueRow, { type ContinueEntry } from './ContinueRow';
import MediaRow from './MediaRow';
import { OPEN_PROFILE } from './Navbar';
import { OPEN_REMOTE } from './RemotePanel';

/**
 * My Sahrae: the phone's account tab (phoneNavCore.ts), in place of the "More" grid.
 * Everything that is the viewer's own on one page, the way a phone app's profile tab
 * gathers it: who is watching, a tile for each personal place, then the two shelves
 * people come back for. Each tile is one tap from the tab bar; before, these sat
 * behind More, and Liked songs was three taps into Music's library.
 */
export default function MeView({ myList, progress, onPlay, onRemove, navigate }: {
  myList: MediaItem[];
  progress: ContinueEntry[];
  onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean, playTrailer?: boolean, season?: number, episode?: number) => void;
  onRemove: (mediaId: number) => void;
  navigate: (tab: string) => void;
}) {
  const { activeProfile, profiles, user } = useAuth();
  const name = activeProfile?.name || user?.displayName || 'You';
  const go = (tab: string) => { haptics.tap(); navigate(tab); };

  const tiles: { icon: typeof Heart; label: string; note: string; tone: string; on: () => void }[] = [
    { icon: Heart, label: 'My List', note: myList.length ? `${myList.length} saved` : 'Save titles for later', tone: 'from-rose-500/35 to-rose-900/10', on: () => go('mylist') },
    { icon: History, label: 'Continue watching', note: progress.length ? `${progress.length} in progress` : 'Pick up where you left off', tone: 'from-amber-500/35 to-amber-900/10', on: () => go('continue') },
    { icon: Music2, label: 'Liked songs', note: 'Your Sauti library', tone: 'from-orange-500/35 to-orange-900/10', on: () => { openMusicAt('liked'); go('music'); } },
    { icon: Download, label: 'Downloads', note: 'For the road', tone: 'from-sky-500/30 to-sky-900/10', on: () => go('downloads') },
    { icon: MonitorSmartphone, label: 'Phone remote', note: 'Control the TV app', tone: 'from-violet-500/30 to-violet-900/10', on: () => { haptics.tap(); window.dispatchEvent(new Event(OPEN_REMOTE)); } },
    { icon: Settings, label: 'Settings', note: 'Language, look, alerts', tone: 'from-zinc-400/25 to-zinc-800/10', on: () => go('settings') },
  ];

  return (
    <div className="me-view pt-[calc(env(safe-area-inset-top)+4.25rem)] md:pt-24 pb-10">
      {/* Who is watching */}
      <section className="px-4 md:px-12">
        <button type="button" onClick={() => { haptics.tap(); window.dispatchEvent(new Event(OPEN_PROFILE)); }}
          className="w-full flex items-center gap-4 p-4 rounded-[22px] bg-white/[0.04] border border-white/10 text-left active:scale-[0.99] transition-transform">
          <span className="w-16 h-16 rounded-2xl overflow-hidden bg-gradient-to-tr from-amber-500 to-rose-500 flex items-center justify-center shrink-0 ring-1 ring-white/15">
            {activeProfile?.avatar ? <img src={activeProfile.avatar} alt="" className="w-full h-full object-cover" /> : <User className="w-7 h-7 text-white" />}
          </span>
          <span className="flex-1 min-w-0">
            <span className="lux-kicker block">{tr('My Sahrae')}</span>
            <span className="lux-h block text-2xl text-white truncate">{name}</span>
            <span className="text-xs text-zinc-400 flex items-center gap-1 mt-0.5">
              {profiles.length > 1 ? <><Repeat2 className="w-3.5 h-3.5" /> {tr('Switch profile')}</> : 'Profile and account'}
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-zinc-500 shrink-0" />
        </button>
      </section>

      {/* A tile for each personal place */}
      <section className="px-4 md:px-12 mt-4 grid grid-cols-2 gap-3">
        {tiles.map(({ icon: Icon, label, note, tone, on }) => (
          <Tile key={label} onClick={on} tone={tone}>
            <Icon className="w-5 h-5 text-white" />
            <span className="mt-auto">
              <span className="block text-[15px] font-semibold text-white leading-tight">{tr(label)}</span>
              <span className="block text-xs text-zinc-400 mt-0.5 truncate">{note}</span>
            </span>
          </Tile>
        ))}
      </section>

      {/* The shelves people come back for */}
      <div className="mt-4">
        <ContinueRow entries={progress.slice(0, 12)} onPlay={onPlay} onRemove={onRemove} />
        {myList.length > 0 && <MediaRow kicker="Saved" title="My List" items={myList.slice(0, 20)} onPlay={onPlay} />}
      </div>
    </div>
  );
}

function Tile({ children, onClick, tone }: { children: ReactNode; onClick: () => void; tone: string }) {
  return (
    <button type="button" onClick={onClick} data-tv-focusable
      className={`h-[6.5rem] p-3.5 rounded-[20px] border border-white/10 bg-gradient-to-br ${tone} flex flex-col items-start text-left active:scale-[0.98] transition-transform`}>
      {children}
    </button>
  );
}
