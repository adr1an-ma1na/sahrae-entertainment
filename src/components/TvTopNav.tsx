import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Radio, Search, User } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useMusic } from '../hooks/useMusic';
import { useRadio } from '../hooks/useRadio';
import { useNotifications } from '../hooks/useNotifications';
import { CoverArt } from './ui/CoverArt';
import { LevelBars } from './ui/SideNowPlaying';
import { isTelevision } from '../tv/spatialNavigation';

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

/** The names of the groups that fold into a dropdown on a narrow laptop or tablet. */
const GROUP_NAMES = ['', 'Watch', 'Listen', 'Library'];
/** Which groups fold first as the screen narrows: Library, then Listen, then Watch. */
const FOLD_ORDER = [3, 2, 1];

/** How far the page moves before the menu slides away. */
const AWAY_PX = 48;

export default function TvTopNav({ activeTab, setActiveTab }: { activeTab: string; setActiveTab: (t: string) => void }) {
  const [away, setAway] = useState(false);
  const tv = isTelevision();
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

  // A laptop or tablet too narrow for every place: fold whole groups into a dropdown, Library
  // first, until the row fits (measured, so it holds for any width, font or now-playing pill).
  // The TV has room for all of them and never folds.
  const listRef = useRef<HTMLElement>(null);
  const [fold, setFold] = useState(0);
  const [, setWidth] = useState(0);
  const [openGroup, setOpenGroup] = useState<number | null>(null);
  const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (tv) return;
    const l = listRef.current;
    if (l && l.scrollWidth > l.clientWidth + 1 && fold < FOLD_ORDER.length) setFold((f) => f + 1);
  });
  useEffect(() => {
    if (tv) return;
    let w = window.innerWidth;
    // Wider: unfold and measure again. Narrower: re-render, so the measure folds more.
    const onResize = () => { if (window.innerWidth > w) setFold(0); w = window.innerWidth; setOpenGroup(null); setWidth(w); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [tv]);
  useEffect(() => {
    if (openGroup === null) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && (e.target as Element).closest?.('[data-top-menu]')) return;
      setOpenGroup(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close);
    window.addEventListener('scroll', close, { passive: true });
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', close); window.removeEventListener('scroll', close); };
  }, [openGroup]);
  useEffect(() => { setOpenGroup(null); }, [activeTab]);
  const folded = (i: number) => !tv && FOLD_ORDER.slice(0, fold).includes(i);

  const groupButton = (i: number) => {
    const on = GROUPS[i].some((t) => t.id === activeTab);
    const open = openGroup === i;
    return (
      <button key={`g${i}`} type="button" data-top-menu aria-haspopup="menu" aria-expanded={open}
        aria-current={on ? 'page' : undefined} className="top-item"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenuAt({ left: Math.min(r.left, window.innerWidth - 230), top: r.bottom + 8 });
          setOpenGroup(open ? null : i);
        }}>
        <span>{on ? (GROUPS[i].find((t) => t.id === activeTab)!.short || GROUPS[i].find((t) => t.id === activeTab)!.label) : GROUP_NAMES[i]}</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
    );
  };

  const item = (t: Item) => {
    const on = activeTab === t.id;
    const Icon = t.icon;
    return (
      <button key={t.id} data-nav={t.id} onClick={() => setActiveTab(t.id)} data-tv-focusable aria-current={on ? 'page' : undefined}
        aria-label={t.label} className="top-item">
        {Icon && <Icon className="w-[1.15em] h-[1.15em]" aria-hidden />}
        <span>{(t.short || t.label)}</span>
      </button>
    );
  };

  return (
    // On a TV it slides away while you browse; with a mouse it stays, and darkens once the
    // page moves under it, so it is always one click away (as on Netflix's website).
    <header className={`tv-top ${tv ? '' : 'is-desk'} ${away ? 'is-away' : ''}`}>
      <div className="tv-top-bar">
        {tv
          ? <span className="tv-top-brand brand-mark" aria-hidden><span className="text-gold">SAHRAE</span></span>
          : <button type="button" onClick={() => setActiveTab('home')} aria-label="Home" className="tv-top-brand brand-mark"><span className="text-gold">SAHRAE</span></button>}
        <nav ref={listRef} className="tv-top-list overflow-x-auto scrollbar-hide" aria-label={'Sections'}>
          {GROUPS.map((g, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="tv-top-sep" aria-hidden />}
              {folded(i) ? groupButton(i) : g.map(item)}
            </Fragment>
          ))}
        </nav>
        {openGroup !== null && menuAt && (
          <div role="menu" data-top-menu aria-label={GROUP_NAMES[openGroup]} className="top-menu lux-enter" style={{ left: menuAt.left, top: menuAt.top }}>
            {GROUPS[openGroup].map((t) => (
              <button key={t.id} role="menuitem" type="button" aria-current={activeTab === t.id ? 'page' : undefined}
                onClick={() => { setOpenGroup(null); setActiveTab(t.id); }} className="top-menu-item">{t.label}</button>
            ))}
          </div>
        )}
        <div className="tv-top-end">
          <TopNowPlaying />
          <button data-nav="settings" onClick={() => setActiveTab('settings')} data-tv-focusable aria-current={activeTab === 'settings' ? 'page' : undefined}
            aria-label={unreadCount ? `${'Settings'}, ${unreadCount} new` : 'Settings'} className="top-item top-me">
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
        aria-label={`${'Stop'} ${radio.playingName || 'Radio'}`} className="top-item top-np">
        <span className="top-np-art grid place-items-center bg-amber-500/25"><Radio className="w-4 h-4 text-amber-200" aria-hidden /></span>
        <span className="top-np-words"><span>{radio.playingName || 'Radio'}</span></span>
      </button>
    );
  }
  if (!active || !current) return null;
  return (
    <button onClick={() => setExpanded(true)} data-tv-focusable aria-label={`${'Now playing'}: ${current.title}`} className="top-item top-np">
      <span className="top-np-art"><CoverArt imageUrl={current.artwork} dominantColor={current.dominantColor} className="w-full h-full" /></span>
      <span className="top-np-words"><span>{current.title}</span></span>
      <LevelBars on={isPlaying && !buffering} />
    </button>
  );
}
