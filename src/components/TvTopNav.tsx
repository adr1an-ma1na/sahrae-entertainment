import { Fragment, useEffect, useState } from 'react';
import { Radio, Search, User } from 'lucide-react';
import { t as tr } from '../i18n';
import { useAuth } from '../hooks/useAuth';
import { useMusic } from '../hooks/useMusic';
import { useRadio } from '../hooks/useRadio';
import { useNotifications } from '../hooks/useNotifications';
import { CoverArt } from './ui/CoverArt';
import { LevelBars } from './ui/SideNowPlaying';

/**
 * The TV's navigation along the top (owner, 2026-12-10: "the approach that Netflix
 * do, whereby they don't have a sidebar ... everything is on a horizontal at the
 * top ... no holding of where the buttons are, and it's transparent").
 *
 * - Words straight on the picture, over a soft dark fade: no bar, no box behind them.
 * - The section you are in is bright with a fine gold line under it; the one the
 *   remote is on turns into a white pill with dark letters, readable across a room.
 * - Three families (Watch, Listen, Your library), told apart by a small dot, so
 *   fourteen places read as three short groups.
 * - Out of the way while you browse: it slides up once the page moves on, and comes
 *   back the moment the remote reaches it (Up from the top of a page, or Back).
 *   The page stays where it was underneath, so Down returns exactly there.
 * - What is playing sits at the right, one press from anywhere, beside your profile.
 *
 * Remote rules live in tv/spatialPick.ts (pickOnPage, a top menu) and
 * tv/spatialNavigation.ts (Back reaches the menu; the menu draws its own focus).
 */
type Item = { id: string; label: string; short?: string; icon?: typeof Search };
const GROUPS: Item[][] = [
  [{ id: 'search', label: 'Search', icon: Search }, { id: 'home', label: 'Home' }],
  [
    { id: 'movies', label: 'Movies' },
    { id: 'series', label: 'Series' },
    { id: 'tv', label: 'Live TV' },
    { id: 'sports', label: 'Live Sports', short: 'Sports' },
    { id: 'channels', label: 'Flow Channels', short: 'Channels' },
  ],
  [
    { id: 'music', label: 'Music' },
    { id: 'podcasts', label: 'Podcasts' },
    { id: 'audiobooks', label: 'Audiobooks', short: 'Books' },
    { id: 'audio', label: 'Radio' },
  ],
  [
    { id: 'mylist', label: 'My List' },
    { id: 'continue', label: 'Continue Watching', short: 'Continue' },
    { id: 'downloads', label: 'Downloads' },
  ],
];
/** Every place the menu reaches (tvnav-check: App's sections are all here). */
export const TOP_NAV_IDS = [...GROUPS.flat().map((i) => i.id), 'settings'];

/** How far the page moves before the menu slides away. */
const AWAY_PX = 48;

export default function TvTopNav({ activeTab, setActiveTab }: { activeTab: string; setActiveTab: (t: string) => void }) {
  const [away, setAway] = useState(false);
  const { unreadCount } = useNotifications();
  const { user, activeProfile } = useAuth();
  const avatar = activeProfile?.avatar || user?.photoURL;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('tv-topnav');
    let frame = 0;
    const check = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; setAway(window.scrollY > AWAY_PX); });
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => {
      root.classList.remove('tv-topnav');
      window.removeEventListener('scroll', check);
      cancelAnimationFrame(frame);
    };
  }, []);
  // A new section opens at its top.
  useEffect(() => { setAway(window.scrollY > AWAY_PX); }, [activeTab]);

  const item = (t: Item) => {
    const on = activeTab === t.id;
    const Icon = t.icon;
    return (
      <button key={t.id} data-nav={t.id} onClick={() => setActiveTab(t.id)} data-tv-focusable aria-current={on ? 'page' : undefined}
        aria-label={tr(t.label)} className="top-item">
        {Icon && <Icon className="w-[1.15em] h-[1.15em]" aria-hidden />}
        <span>{tr(t.short || t.label)}</span>
      </button>
    );
  };

  return (
    <header className={`tv-top ${away ? 'is-away' : ''}`}>
      <div className="tv-top-bar">
        <span className="tv-top-brand brand-mark" aria-hidden><span className="text-gold">SAHRAE</span></span>
        <nav className="tv-top-list overflow-x-auto scrollbar-hide" aria-label={tr('Sections')}>
          {GROUPS.map((g, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="tv-top-sep" aria-hidden />}
              {g.map(item)}
            </Fragment>
          ))}
        </nav>
        <div className="tv-top-end">
          <TopNowPlaying />
          <button data-nav="settings" onClick={() => setActiveTab('settings')} data-tv-focusable aria-current={activeTab === 'settings' ? 'page' : undefined}
            aria-label={unreadCount ? `${tr('Settings')}, ${unreadCount} new` : tr('Settings')} className="top-item top-me">
            <span className="top-avatar">{avatar ? <img src={avatar} alt="" /> : <User className="w-5 h-5" aria-hidden />}</span>
            {unreadCount > 0 && <span className="top-dot" aria-hidden />}
          </button>
        </div>
      </div>
    </header>
  );
}

/** What is playing, at the right of the menu: OK opens the player (a station: stops it). */
function TopNowPlaying() {
  const { current, active, isPlaying, buffering, setExpanded } = useMusic();
  const radio = useRadio();
  if (radio.playingUrl) {
    return (
      <button onClick={() => radio.togglePlay(radio.playingUrl!, radio.playingName || '')} data-tv-focusable
        aria-label={`${tr('Stop')} ${radio.playingName || tr('Radio')}`} className="top-item top-np">
        <span className="top-np-art grid place-items-center bg-amber-500/25"><Radio className="w-4 h-4 text-amber-200" aria-hidden /></span>
        <span className="top-np-words"><span>{radio.playingName || tr('Radio')}</span></span>
      </button>
    );
  }
  if (!active || !current) return null;
  return (
    <button onClick={() => setExpanded(true)} data-tv-focusable aria-label={`${tr('Now playing')}: ${current.title}`} className="top-item top-np">
      <span className="top-np-art"><CoverArt imageUrl={current.artwork} dominantColor={current.dominantColor} className="w-full h-full" /></span>
      <span className="top-np-words"><span>{current.title}</span></span>
      <LevelBars on={isPlaying && !buffering} />
    </button>
  );
}
