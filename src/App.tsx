/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, startTransition, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import { LuxChapter } from './components/ui/Lux';
import MediaRow from './components/MediaRow';
import Top10Row from './components/Top10Row';
import MediaGrid from './components/MediaGrid';
const PlayerModal = lazyView(() => import('./components/PlayerModal'));
import { openPlayer, closePlayer, usePlayerConfig, usePlayerOpen, isPlayerOpen, onPlayerOpenChange } from './services/playerStore';
import { keepAfter, keepLimit } from './services/keepScreens';
import RemotePanel from './components/RemotePanel';
import NotifyAsk from './components/NotifyAsk';
import { askForConcierge } from './services/conciergeOpen';
import TasteCard from './components/TasteCard';
import { buildProfile } from './services/tasteProfile';
import { discoverWith } from './services/tmdb';
import { LOCAL_ROWS, localQuery } from './services/discoverCore';
import WatchParty from './components/WatchParty';
import PartyHost from './components/PartyHost';
import PartyGuest from './components/PartyGuest';
import MoveFromSpotify from './components/MoveFromSpotify';
import { partyInUrl } from './services/party';
import { setRoomOpener } from './services/room';
import { setScreenHandlers, startScreen } from './services/remote';
import { isTelevision } from './tv/spatialNavigation';
const AudioHubView = lazyView(() => import('./components/AudioHubView'));
const PodcastsView = lazyView(() => import('./components/PodcastsView'));
const AudiobooksView = lazyView(() => import('./components/AudiobooksView'));
const LiveTVView = lazyView(() => import('./components/LiveTVView'));
const SportsView = lazyView(() => import('./components/SportsView'));
const ContinueWatchingView = lazyView(() => import('./components/ContinueWatchingView'));
const FlowChannelsView = lazyView(() => import('./components/FlowChannelsView'));
import GlobalAudioPlayer from './components/GlobalAudioPlayer';
import ProfileSelection from './components/ProfileSelection';
import SignInGate, { NewPasswordSheet } from './components/SignInGate';
import LegalCenter from './components/LegalCenter';
import ConsentBanner from './components/ConsentBanner';
import SearchBox from './components/SearchBox';
import { onRecovery } from './firebase';
const DiscoveryView = lazyView(() => import('./components/DiscoveryView'));
const TalentExplorer = lazyView(() => import('./components/TalentExplorer'));
import TvTopNav from './components/TvTopNav';
import MusicKeepAwake from './components/MusicKeepAwake';
import BottomTabBar from './components/BottomTabBar';
import PodcastProgressTracker from './components/PodcastProgressTracker';
const MusicView = lazyView(() => import('./components/MusicView'));
const DownloadsView = lazyView(() => import('./components/DownloadsView'));
import MusicPlayer from './components/MusicPlayer';
import AddToPlaylistSheet from './components/AddToPlaylistSheet';
import { BrowseSkeleton, GridSkeleton, ListSkeleton } from './components/PageSkeleton';
import SpotlightBand from './components/SpotlightBand';
import ContinueRow from './components/ContinueRow';
import { RefreshCw, Heart, Search, Film, Users, Sparkles, ChevronRight } from 'lucide-react';
import { fetchTrending, fetchDiscover, searchMedia, fetchGenres, fetchRecommendations, MediaItem, Genre } from './services/tmdb';
import { useMyList } from './hooks/useMyList';
import { claimDevice } from './services/deviceOwner';
import { forgetPagePlace } from './tv/spatialNavigation';
import { tabFromHash, hashFor, pushesHistory, isOurs, setShownSection, type HistoryState } from './services/webHistory';
import TvFocusPreview from './components/TvFocusPreview';
import HoverPreview from './components/HoverPreview';
import { runNotifications, askForMatch, FOLLOWS_CHANGED, type RunInput } from './services/notify';
import { OPEN_EVENT } from './services/deviceNotify';
import { useWatchProgress } from './hooks/useWatchProgress';
import { useTheme } from './hooks/useTheme';
import { useAuth } from './hooks/useAuth';
import { haptics } from './services/haptics';
import SplashIntro from './components/SplashIntro';
import { SYNC_WAIT_MS, syncReloadedRecently, markSyncReload } from './services/syncGate';
import Onboarding, { TasteGenre } from './components/Onboarding';
import EmptyState from './components/EmptyState';
import Coachmark from './components/Coachmark';
import { applyEq, loadEq } from './services/eq';
const SettingsView = lazyView(() => import('./components/SettingsView'));
const MeView = lazyView(() => import('./components/MeView'));
import { startSync } from './services/cloudSync';
import Illustration from './components/ui/Illustration';
import { LuxHeader, LuxGlow, LuxSeg } from './components/ui/Lux';
import { crumb } from './services/bootCrumbs';
import { lazyView, preloadViews } from './services/lazyView';

/** The film player, on its own: it alone re-renders as it opens and closes. */
function PlayerHost() {
  const c = usePlayerConfig();
  // Once opened it stays mounted (closed), so the next film opens without loading it again.
  const opened = useRef(false);
  if (c.isOpen) opened.current = true;
  if (!c.isOpen && !opened.current) return null;
  return (
    <Suspense fallback={null}>
      <PlayerModal isOpen={c.isOpen} mediaId={c.mediaId} mediaType={c.mediaType} startInInfo={c.startInInfo}
        initialSeason={c.initialSeason} initialEpisode={c.initialEpisode} playTrailer={c.playTrailer} onClose={closePlayer} />
    </Suspense>
  );
}

/** Not over a film, nor during the opening. */
function NotifyAskHost({ shown }: { shown: boolean }) {
  const open = usePlayerOpen();
  return <NotifyAsk ready={shown && !open} />;
}

/** "What to Watch" pauses its preview while the player is open. */
function FlowChannelsHost({ onPlay }: { onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void }) {
  const open = usePlayerOpen();
  return <FlowChannelsView onPlay={onPlay} paused={open} />;
}

/** A screen wide enough for the top menu (tablet, laptop): the width where phones switch to tabs. */
function useWide(): boolean {
  const q = '(min-width: 768px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

export default function App() {
  const { user, activeProfile, loading: authLoading } = useAuth();
  // Opened from a password-reset email: ask for the new password first.
  const [recovering, setRecovering] = useState(false);
  // A guest at someone's party (?party=CODE): only the party page, no account needed (PartyGuest).
  const [partyGuest] = useState(() => partyInUrl());
  useEffect(() => onRecovery(setRecovering), []);
  const screen = authLoading ? 'starting' : (user && !activeProfile) ? 'profiles' : user ? 'app:signed-in' : 'app:guest';
  useEffect(() => { crumb(`screen:${screen}`); }, [screen]);

  /**
   * Sync the signed-in listener's library to the server.
   *
   * Keyed on the user so signing in or out re-runs it. A pull that actually
   * changed something reloads once, because playlists, likes and progress are
   * read into state at startup by half a dozen hooks and there is no honest way
   * to refresh them all in place — a reload is blunt but correct, and it only
   * happens when the server genuinely had newer data.
   *
   * The intro waits for that first pull (up to SYNC_WAIT_MS) behind the dark
   * it opens from. Before, the intro started at once and the reload that a
   * newer library brings played it again: a TV opened after the phone had
   * been used did that nearly every time (owner, 2026-11-03).
   */
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    if (authLoading) return;
    if (!user) { setSynced(true); return; }
    // Another account's library is on this device: put it aside and show this account's
    // own (services/deviceOwner.ts). The reload starts every screen from the right one.
    if (claimDevice(user.uid)) { window.location.reload(); return; }
    const t = window.setTimeout(() => setSynced(true), SYNC_WAIT_MS);
    // A second newer copy straight after a reload is not chased again (no reload loop).
    const stop = startSync(
      () => { if (syncReloadedRecently()) setSynced(true); else { markSyncReload(); window.location.reload(); } },
      () => setSynced(true),
    );
    return () => { clearTimeout(t); stop(); };
  }, [user, authLoading]);
  // The section in the address opens on reload or from a link (services/webHistory.ts).
  const [activeTab, setActiveTab] = useState(() => tabFromHash(window.location.hash) || 'home');
  // The menu answers at once; the section itself is built in small slices (startTransition),
  // so the remote and the finger are never locked out while it is.
  const [menuTab, setMenuTab] = useState(() => tabFromHash(window.location.hash) || 'home');
  // The browser's Back and Forward (services/webHistory.ts): each section an entry, an open
  // film one more, so Back closes the film, then goes to the section before.
  const activeRef = useRef(activeTab); activeRef.current = activeTab;
  // Each section starts the remote afresh (spatialNavigation.forgetPagePlace).
  useEffect(() => { forgetPagePlace(); }, [activeTab, user?.uid]);
  // Someone else signing in starts on Home, not on the last person's section (QA).
  const lastUid = useRef<string | null>(null);
  useEffect(() => {
    const uid = user?.uid || null;
    if (uid && lastUid.current && lastUid.current !== uid) { setMenuTab('home'); setActiveTab('home'); }
    if (uid) lastUid.current = uid;
  }, [user?.uid]);
  const popped = useRef(false);
  const closedByBack = useRef(false);
  useEffect(() => {
    setShownSection(activeTab);
    const url = window.location.pathname + window.location.search + hashFor(activeTab);
    const st: HistoryState = { sahrae: true, tab: activeTab };
    try {
      if (!pushesHistory() || !isOurs(window.history.state)) { window.history.replaceState(st, '', url); return; }
      if (popped.current) { popped.current = false; return; }
      if (window.history.state.tab === activeTab) return;
      window.history.pushState(st, '', url);
    } catch { /* a sandboxed frame without history */ }
  }, [activeTab]);
  useEffect(() => {
    if (!pushesHistory()) return;
    const onPop = () => {
      if (isPlayerOpen()) { closedByBack.current = true; closePlayer(); }
      const tab = tabFromHash(window.location.hash);
      if (!tab || tab === activeRef.current) return; // a legal page's address, or the film's own entry
      popped.current = true;
      setMenuTab(tab);
      startTransition(() => { setActiveTab(tab); if (tab !== 'search') setSearchQuery(''); });
    };
    const offPlayer = onPlayerOpenChange((open) => {
      try {
        if (open) { window.history.pushState({ sahrae: true, tab: activeRef.current, layer: 'player' } satisfies HistoryState, '', window.location.href); return; }
        if (closedByBack.current) { closedByBack.current = false; return; }
        // Closed on screen: its entry goes too, so Back does not reopen nothing.
        if (isOurs(window.history.state) && window.history.state.layer === 'player') window.history.back();
      } catch { /* no history */ }
    });
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('popstate', onPop); offPlayer(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Sections kept built but not drawn (services/keepScreens.ts), each as it was last drawn.
  const keptScreens = useRef<{ order: string[]; made: Map<string, ReactNode>; scroll: Map<string, number>; last: string }>({ order: [], made: new Map(), scroll: new Map(), last: 'home' });
  useLayoutEffect(() => {
    const k = keptScreens.current;
    if (k.last === activeTab) return;
    k.last = activeTab;
    window.scrollTo(0, k.scroll.get(activeTab) ?? 0);
  }, [activeTab]);
  // Screens are fetched once the opening has finished, so they never compete with it.
  useEffect(() => {
    const t = window.setTimeout(preloadViews, 3500);
    return () => window.clearTimeout(t);
  }, []);
  // The page is built once the intro is on screen (SplashIntro onShown): on a TV, building it first held the screen past the intro.
  const [introShown, setIntroShown] = useState(false);
  useEffect(() => { crumb(`tab:${activeTab}`); }, [activeTab]);
  const [searchQuery, setSearchQuery] = useState('');
  // Desktop/TV sidebar can be hidden to reclaim the full width; the CSS class
  // `nav-collapsed` (index.css) zeroes the lg:pl-64 / lg:left-64 shell offsets.
  const wide = useWide();
  const [navCollapsed] = useState<boolean>(() => { try { return localStorage.getItem('sahrae.navCollapsed') === '1'; } catch { return false; } });
  useEffect(() => {
    try { localStorage.setItem('sahrae.navCollapsed', navCollapsed ? '1' : '0'); } catch { /* ignore */ }
    document.documentElement.classList.toggle('nav-collapsed', navCollapsed);
  }, [navCollapsed]);
  
  // Data states
  const [trending, setTrending] = useState<MediaItem[]>([]);
  const [trendingSeries, setTrendingSeries] = useState<MediaItem[]>([]);
  const [movies, setMovies] = useState<MediaItem[]>([]);
  const [series, setSeries] = useState<MediaItem[]>([]);
  const [awardDramas, setAwardDramas] = useState<MediaItem[]>([]);
  const [sciFi, setSciFi] = useState<MediaItem[]>([]);
  const [bingeShows, setBingeShows] = useState<MediaItem[]>([]);
  const [searchResults, setSearchResults] = useState<MediaItem[]>([]);
  const [heroItem, setHeroItem] = useState<MediaItem | null>(null);
  const [movieGenres, setMovieGenres] = useState<Genre[]>([]);
  const [tvGenres, setTvGenres] = useState<Genre[]>([]);
  const [recommendations, setRecommendationsState] = useState<{ items: MediaItem[], basedOn: string } | null>(null);
  const [loading, setLoading] = useState(true);
  // The search's own "looking": the catalogue's `loading` swaps a page for a
  // skeleton, and on Search that unmounted the box being typed in, so every
  // pause in typing closed the keyboard and threw the viewer out (2026-11-13).
  const [searchLoading, setSearchLoading] = useState(false);
  // Answers can come back out of order; only the newest search may fill the page.
  const searchSeq = useRef(0);
  
  // Search filters
  const [searchCategory, setSearchCategory] = useState<'media' | 'talent'>('media');
  const [searchType, setSearchType] = useState<'all' | 'movie' | 'tv'>('all');
  const [searchYear, setSearchYear] = useState<string>('');
  const [searchGenre, setSearchGenre] = useState<number | null>(null);
  const [searchSortBy, setSearchSortBy] = useState<string>('popularity.desc');
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreSearch, setHasMoreSearch] = useState(true);
  
  const { myList, toggleMyList } = useMyList();
  const { progress, removeProgress } = useWatchProgress();
  const { theme, toggleTheme } = useTheme();

  // Player state lives in services/playerStore.ts (PlayerHost below): opening or
  // closing the player no longer re-renders this whole screen.

  const [initialLoadError, setInitialLoadError] = useState<boolean>(false);

  // Onboarding is per-ACCOUNT (keyed by uid), not per-device, so a newly
  // registered user always gets it even on a device someone else already
  // onboarded. Guests fall back to the shared device flag.
  const DEVICE_ONBOARD_KEY = 'sahrae.onboarded.v1';
  const onboardKey = () => { const u = user as any; return u ? `sahrae.onboarded.u.${u.uid || u.id || u.email || 'acct'}` : DEVICE_ONBOARD_KEY; };
  const [appOnboarded, setAppOnboarded] = useState<boolean>(true);
  const [tasteGenres, setTasteGenres] = useState<TasteGenre[]>(() => { try { return JSON.parse(localStorage.getItem('sahrae.taste.genres.v1') || '[]'); } catch { return []; } });
  const [forYou, setForYou] = useState<MediaItem[]>([]);
  const [kenyaItems, setKenyaItems] = useState<MediaItem[]>([]);
  const [africaItems, setAfricaItems] = useState<MediaItem[]>([]);
  // The showcase is today's top five; the spotlight band further down never repeats one.
  const heroIds = useMemo(() => new Set(trending.filter((m) => m.backdrop_path).slice(0, 5).map((m) => m.id)), [trending]);
  const genreName = useMemo(() => {
    const names = new Map<number, string>();
    [...movieGenres, ...tvGenres].forEach((g) => names.set(g.id, g.name));
    return (id: number) => names.get(id);
  }, [movieGenres, tvGenres]);
  const spotlightItem = useMemo(() => {
    const pool = [...awardDramas, ...sciFi, ...bingeShows, ...movies]
      .filter((m) => m && m.backdrop_path && !heroIds.has(m.id));
    if (!pool.length) return null;
    // Stable for the day so the page does not reshuffle on every render.
    const dayKey = Math.floor(Date.now() / 86400000);
    return pool[dayKey % pool.length];
  }, [awardDramas, sciFi, bingeShows, movies, heroIds]);
  useEffect(() => {
    if (authLoading) return; // wait until we know who (if anyone) is signed in
    try {
      const accountKey = onboardKey();
      if (localStorage.getItem(accountKey) === '1') { setAppOnboarded(true); return; }
      // Signing in must NOT replay onboarding. The key switches from the device
      // flag to a per-account one the moment `user` appears, so someone who
      // onboarded as a guest and then signed in used to land straight back in
      // the flow. If this device has already been through it, carry that onto
      // the account and move on. A genuinely new device still onboards once.
      // Only the guest's own run carries over: a device where another account already
      // onboarded does not skip it for a new person (QA: a second account got the first's tastes).
      const otherAccount = Object.keys(localStorage).some((k) => k.startsWith('sahrae.onboarded.u.') && k !== accountKey);
      if (localStorage.getItem(DEVICE_ONBOARD_KEY) === '1' && !otherAccount) {
        localStorage.setItem(accountKey, '1');
        setAppOnboarded(true);
        return;
      }
      setAppOnboarded(false);
    } catch { setAppOnboarded(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading]);
  const finishOnboarding = (genres: TasteGenre[]) => {
    // Always stamp the device flag too, so a later sign-in or sign-out never
    // resurfaces the flow on a device that has already completed it.
    try {
      localStorage.setItem(onboardKey(), '1');
      localStorage.setItem(DEVICE_ONBOARD_KEY, '1');
      localStorage.setItem('sahrae.taste.genres.v1', JSON.stringify(genres));
    } catch { /* ignore */ }
    setTasteGenres(genres); setAppOnboarded(true); forgetPagePlace();
  };


  /**
   * Load the Home screen in two waves, and never throw away work that succeeded.
   *
   * WHAT THIS REPLACES, because it failed in a specific and bad way:
   * the previous version raced Promise.allSettled over nine requests against one
   * fifteen-second timeout. allSettled cannot reject — but the RACE can, and when
   * the timeout won it discarded every response that had already arrived and
   * showed "Network Error" for the whole app. Nine parallel TLS handshakes on a
   * slow connection (an Android emulator, a weak mobile signal) exceed fifteen
   * seconds easily, so the app went from fully working to fully broken with
   * nothing in between.
   *
   * Now each request carries its own timeout and retry (see tmdbFetch), so there
   * is no global deadline to blow, and the two waves mean the screen appears as
   * soon as there is something to show rather than waiting on the slowest rail.
   */
  const loadInitialData = async () => {
    setLoading(true);
    setInitialLoadError(false);

    try {
      // Wave 1 — the minimum Home needs to render anything at all.
      const [trendingRes, moviesRes] = await Promise.allSettled([
        fetchTrending('movie'),
        fetchDiscover('movie', 1),
      ]);
      const trendingData = trendingRes.status === 'fulfilled' ? trendingRes.value : [];
      const moviesData = moviesRes.status === 'fulfilled' ? moviesRes.value : [];

      setTrending(trendingData);
      setMovies(moviesData);

      // Only a total blank is an error. One failed rail is not.
      if (trendingData.length === 0 && moviesData.length === 0) {
        setInitialLoadError(true);
        return;
      }
      if (trendingData.length > 0) {
        setHeroItem(trendingData[Math.floor(Math.random() * Math.min(5, trendingData.length))]);
      }
    } catch (error) {
      console.error('Failed to fetch the initial catalog:', error);
      setInitialLoadError(true);
      return;
    } finally {
      setLoading(false);
    }

    // Wave 2 — the remaining rails, filled in as they land. Deliberately not
    // awaited: a slow genre rail must never hold up a screen that already has
    // something on it, and each failure is confined to its own shelf.
    const fill = <T,>(p: Promise<T>, apply: (v: T) => void) => {
      p.then(apply).catch((e) => console.warn('[sahrae] a Home rail failed to load:', e));
    };
    fill(fetchTrending('tv'), setTrendingSeries);
    fill(fetchDiscover('tv', 1), setSeries);
    fill(fetchGenres('movie'), setMovieGenres);
    fill(fetchGenres('tv'), setTvGenres);
    fill(fetchDiscover('movie', 1, 18, 'vote_average.desc'), setAwardDramas);
    fill(fetchDiscover('movie', 1, 878, 'vote_average.desc'), setSciFi);
    fill(fetchDiscover('tv', 1, undefined, 'vote_average.desc'), setBingeShows);
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  // One taste across films, music and sport (services/tasteProfile.ts). The
  // For You row follows the strongest film or series genre from what is
  // actually watched, with the onboarding picks as the starting point.
  const profile = useMemo(() => buildProfile(progress, tasteGenres), [progress, tasteGenres]);
  const topScreen = profile.screen[0];
  useEffect(() => {
    if (!topScreen) { setForYou([]); return; }
    fetchDiscover(topScreen.type, 1, topScreen.id, 'popularity.desc').then(setForYou).catch(() => {});
  }, [topScreen?.id, topScreen?.type]);

  // Local first: films and series made in Kenya, and stories from across Africa.
  useEffect(() => {
    Promise.all([
      discoverWith('movie', localQuery(LOCAL_ROWS.kenya.origin, 'movie')).catch(() => []),
      discoverWith('tv', localQuery(LOCAL_ROWS.kenya.origin, 'tv')).catch(() => []),
    ]).then(([m, s]) => {
      const mixed: MediaItem[] = [];
      for (let i = 0; i < Math.max(m.length, s.length); i++) { if (s[i]) mixed.push(s[i]); if (m[i]) mixed.push(m[i]); }
      setKenyaItems(mixed.filter((x) => x.poster_path).slice(0, 20));
    });
    discoverWith('movie', localQuery(LOCAL_ROWS.africa.origin, 'movie')).then((r) => setAfricaItems(r.filter((x) => x.poster_path))).catch(() => {});
  }, []);

  // Re-apply the saved equalizer to the native global audio effects on launch.
  useEffect(() => { applyEq(loadEq()); }, []);

  // ── Global tactile layer ──────────────────────────────────────────────
  // One delegated listener gives the WHOLE app a native "tap" on every
  // interactive press (buttons, links, focusables, tabs), not just music.
  // pointerdown = feedback fires the instant the finger lands. Throttled so a
  // tap never double-buzzes, and fully guarded so it no-ops off-device.
  useEffect(() => {
    let last = 0;
    const SEL = 'button, a, [role="button"], [role="tab"], [data-tv-focusable], input[type="range"], select, summary, label';
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || !t.closest) return;
      const hit = t.closest(SEL);
      if (!hit) return;
      if ((hit as HTMLButtonElement).disabled) return;
      const now = Date.now();
      if (now - last < 60) return; // de-dupe rapid synthetic events
      last = now;
      haptics.tap();
    };
    window.addEventListener('pointerdown', onDown, { capture: true, passive: true });

    // (No scroll haptic — firing the vibration motor mid-scroll can micro-stutter
    //  scrolling on lower-end Android. Press haptics above stay.)
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true } as EventListenerOptions);
    };
  }, []);

  // "Because you watched" follows what is in Continue Watching or My List now: emptied,
  // it goes; a late answer for an earlier title is dropped (QA, 2026-12-10).
  useEffect(() => {
    let live = true;
    const setRecommendations = (r: Parameters<typeof setRecommendationsState>[0]) => { if (live) setRecommendationsState(r); };
    const loadRecommendations = async () => {
      if (!progress.length && !myList.length) { setRecommendations(null); return; }
      if (progress.length > 0) {
        const lastWatched = progress[0];
        try {
          const recs = await fetchRecommendations(lastWatched.mediaId, lastWatched.mediaType);
          if (recs.length > 0) {
            setRecommendations({
              items: recs,
              basedOn: lastWatched.item?.title || lastWatched.item?.name || 'what you watched'
            });
          }
        } catch (error) {
          console.error("Failed to fetch recommendations:", error);
        }
      } else if (myList.length > 0) {
        const lastAdded = myList[0];
        try {
          const recs = await fetchRecommendations(lastAdded.id, lastAdded.media_type || 'movie');
          if (recs.length > 0) {
            setRecommendations({
              items: recs,
              basedOn: lastAdded.title || lastAdded.name || 'your list'
            });
          }
        } catch (error) {
          console.error("Failed to fetch recommendations:", error);
        }
      }
    };
    
    loadRecommendations();
    return () => { live = false; };
  }, [progress.length > 0 ? progress[0].mediaId : null, myList.length > 0 ? myList[0].id : null]);

  const fetchSearchResults = async (query: string, type: 'all' | 'movie' | 'tv', genre: number | null, year: string, sortBy: string, page: number) => {
    if (!query && !genre && !year && sortBy === 'popularity.desc') {
      // Default initial discover
      const discoverType = type === 'all' ? 'movie' : type;
      const results = await fetchDiscover(discoverType, page, genre || undefined, sortBy, year || undefined);
      return { results, totalPages: 500 };
    }
    
    if (!query) {
      // Use discover API if no text query
      const discoverType = type === 'all' ? 'movie' : type; // Default to movie if all
      const results = await fetchDiscover(discoverType, page, genre || undefined, sortBy, year || undefined);
      return { results, totalPages: 500 }; // TMDB discover typically has 500 pages
    } else {
      // Use search API
      return await searchMedia(query, page);
    }
  };

  const genreWordRef = useRef(false);
  const handleSearch = async (query: string) => {
    let actualQuery = query;
    let actualGenre = searchGenre;
    let actualType = searchType;

    // Check if query matches a genre
    const lowerQuery = query.toLowerCase().trim();
    const matchedMovieGenre = movieGenres.find(g => g.name.toLowerCase() === lowerQuery);
    const matchedTvGenre = tvGenres.find(g => g.name.toLowerCase() === lowerQuery);
    
    if (matchedMovieGenre || matchedTvGenre) {
      actualQuery = '';
      actualGenre = matchedMovieGenre?.id || matchedTvGenre?.id || null;
      actualType = matchedMovieGenre ? 'movie' : 'tv';
      setSearchGenre(actualGenre);
      setSearchType(actualType);
      genreWordRef.current = true;
    } else if (genreWordRef.current) {
      // A genre typed as a word set the filters for that search only (QA, 2026-12-10:
      // "Drama", then a series by name, found nothing behind hidden Movies/Drama filters).
      genreWordRef.current = false;
      actualGenre = null; actualType = 'all';
      setSearchGenre(null); setSearchType('all');
    }

    const seq = ++searchSeq.current;
    setSearchQuery(actualQuery);
    setActiveTab('search'); setMenuTab('search');
    setSearchPage(1);
    setHasMoreSearch(true);
    setSearchLoading(true);
    const timeoutId = setTimeout(() => setSearchLoading(false), 10000);
    try {
      const { results, totalPages } = await fetchSearchResults(actualQuery, actualType, actualGenre, searchYear, searchSortBy, 1);
      if (seq !== searchSeq.current) return;
      setSearchResults(results);
      if (1 >= totalPages || results.length === 0) setHasMoreSearch(false);
    } catch (error) {
      console.error("Search failed:", error);
    } finally {
      clearTimeout(timeoutId);
      if (seq === searchSeq.current) setSearchLoading(false);
    }
  };

  // Effect to refetch when filters change
  useEffect(() => {
    if (activeTab !== 'search') return;
    
    const fetchFiltered = async () => {
      const seq = ++searchSeq.current;
      setSearchPage(1);
      setHasMoreSearch(true);
      setSearchLoading(true);
      try {
        const { results, totalPages } = await fetchSearchResults(searchQuery, searchType, searchGenre, searchYear, searchSortBy, 1);
        if (seq !== searchSeq.current) return;
        setSearchResults(results);
        if (1 >= totalPages || results.length === 0) setHasMoreSearch(false);
      } catch (error) {
        console.error("Search failed:", error);
      } finally {
        if (seq === searchSeq.current) setSearchLoading(false);
      }
    };
    
    // Only fetch if we have some criteria
    if (searchQuery || searchGenre || searchYear || searchSortBy !== 'popularity.desc' || searchType !== 'all') {
      fetchFiltered();
    }
  }, [searchType, searchGenre, searchYear, searchSortBy]);

  const loadMoreSearchResults = useCallback(async () => {
    if (!hasMoreSearch || searchLoading) return;
    const nextPage = searchPage + 1;
    const seq = searchSeq.current;
    setSearchPage(nextPage);
    setSearchLoading(true);
    try {
      const { results, totalPages } = await fetchSearchResults(searchQuery, searchType, searchGenre, searchYear, searchSortBy, nextPage);
      if (seq !== searchSeq.current) return;
      if (results.length === 0) {
        setHasMoreSearch(false);
      } else {
        setSearchResults(prev => {
          const newItems = results.filter(r => !prev.some(p => p.id === r.id));
          return [...prev, ...newItems];
        });
        if (nextPage >= totalPages) setHasMoreSearch(false);
      }
    } catch (error) {
      console.error("Search failed:", error);
    } finally {
      if (seq === searchSeq.current) setSearchLoading(false);
    }
  }, [searchPage, searchQuery, searchType, searchGenre, searchYear, searchSortBy, hasMoreSearch, searchLoading]);

  const observer = useRef<IntersectionObserver | null>(null);
  const lastElementRef = useCallback((node: HTMLDivElement | null) => {
    if (searchLoading) return;
    if (observer.current) observer.current.disconnect();
    // The next page is fetched well before the last result is reached, not at it
    // (owner, 2026-11-19: lag when scrolling, on laptop, TV and phone).
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMoreSearch) {
        loadMoreSearchResults();
      }
    }, { rootMargin: '1200px 0px' });
    if (node) observer.current.observe(node);
  }, [searchLoading, hasMoreSearch, loadMoreSearchResults]);

  const filteredSearchResults = searchResults.filter(item => {
    // If we used discover API, it already filtered by type, genre, year.
    // If we used search API, we need to filter client-side.
    if (searchQuery) {
      if (searchType !== 'all' && item.media_type !== searchType) return false;
      
      if (searchYear) {
        const year = item.release_date?.slice(0, 4) || item.first_air_date?.slice(0, 4);
        if (year !== searchYear) return false;
      }
      
      if (searchGenre && item.genre_ids && !item.genre_ids.includes(searchGenre)) {
        return false;
      }
    }
    
    return true;
  });

  // The same function on every render, so a shelf is not redrawn for a new onPlay.
  const handlePlay = useCallback((id: number, type: 'movie' | 'tv', startInInfo: boolean = true, playTrailer: boolean = false, season?: number, episode?: number) => {
    haptics.press();
    openPlayer({ mediaId: id, mediaType: type, startInInfo, initialSeason: season, initialEpisode: episode, playTrailer });
  }, []);

  const renderContent = () => {
    // `loading` tracks the TMDB catalog fetch. Destinations that don't read TMDB
    // must be listed here or they sit behind a skeleton waiting on data they
    // never use — 'music' was missing, so Sauti stalled on a cold start.
    const NEEDS_TMDB = !['home', 'radio', 'audio', 'music', 'podcasts', 'audiobooks', 'tv', 'sports', 'continue', 'settings', 'search', 'me'].includes(activeTab);
    if (loading && NEEDS_TMDB) {
      // A skeleton in the shape of the destination, not a spinner over a blank
      // screen: the layout stays still, and the wait reads as "loading this"
      // rather than "loading something".
      if (activeTab === 'mylist' || activeTab === 'downloads') return <ListSkeleton />;
      return <BrowseSkeleton hero={false} rails={4} />;
    }

    switch (activeTab) {
      case 'home':
        if (initialLoadError) {
          return (
            <div className="flex flex-col items-center justify-center min-h-[70vh] px-4 text-center">
              <Illustration name="offline" className="w-52 md:w-60 h-auto mb-5" />
              <h2 className="text-2xl font-bold text-white mb-2">Can't reach the catalogue</h2>
              <p className="text-zinc-400 max-w-sm mb-8">The movie database didn't answer. Check your connection and try again. If you use an ad blocker, it may be blocking it.</p>
              <button 
                onClick={loadInitialData}
                disabled={loading}
                className="btn-gold flex items-center gap-2 px-6 py-3 font-bold rounded-full disabled:opacity-50"
              >
                <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Retrying...' : 'Retry Connection'}
              </button>
            </div>
          );
        }

        return (
          <>
            <Hero
              items={heroItem ? trending : []}
              onPlay={handlePlay}
              genreName={genreName}
              inList={(id) => myList.some((m) => m.id === id)}
              onToggleList={toggleMyList}
            />
            {/* A phone's banner is a framed card (Hero), so the rows follow it rather than rise over it. */}
            <div className="mt-1 md:-mt-16 relative z-10 pb-16">
              <div className="px-4 md:px-12"><Coachmark id="home" text="Press Play on any title to start, or tap a poster for details, trailers, and episodes." /></div>
              {/* Somewhere to return to, before anything to discover. */}
              <ContinueRow
                entries={progress.slice(0, 12).map((p) => ({
                  mediaId: p.mediaId, mediaType: p.mediaType, season: p.season, episode: p.episode, item: p.item, position: p.position, duration: p.duration,
                }))}
                onPlay={handlePlay}
                onRemove={removeProgress}
              />
              {/* The page reads in chapters, each with its own title, so a long
                  run of shelves has a shape: tonight, you, home, the collection. */}
              <LuxChapter kicker="Tonight" title="Made for tonight" note="Today's charts, and titles that fit the time you have." />
              <button type="button" onClick={() => { askForConcierge(); navigate('channels'); }} data-tv-focusable
                className="mt-6 mx-4 md:mx-12 w-[calc(100%-2rem)] md:w-[calc(100%-6rem)] lux-spot p-5 md:p-7 flex items-center gap-4 md:gap-6 text-left">
                <span className="w-12 h-12 md:w-14 md:h-14 shrink-0 rounded-full flex items-center justify-center bg-[rgb(var(--acc-rgb)/.18)] text-[rgb(var(--acc-rgb))]"><Sparkles className="w-6 h-6" /></span>
                <span className="min-w-0 flex-1">
                  <span className="lux-title block text-2xl md:text-4xl pb-1">Don't know what to watch?</span>
                  <span className="block text-sm md:text-base text-zinc-300">Answer four quick questions and get one good answer.</span>
                </span>
                <ChevronRight aria-hidden className="w-6 h-6 shrink-0 text-zinc-400" />
              </button>
              <Top10Row items={trending} onPlay={handlePlay} />
              <Top10Row items={trendingSeries} onPlay={handlePlay} title={'Top 10 Series Today'} />

              {(forYou.length > 0 || (recommendations && recommendations.items.length > 0) || profile.screen.length > 0 || profile.music.length > 0 || profile.sports.length > 0) && (
                <LuxChapter kicker="For you" title="Picked for you" note="From what you watch on this device." />
              )}
              <TasteCard profile={profile} onGenre={(name) => handleSearch(name)} onNavigate={navigate} />
              {forYou.length > 0 && topScreen && <MediaRow kicker="Your taste" title={`For You · ${topScreen.name}`} items={forYou} onPlay={handlePlay} defaultType={topScreen.type} isLoading={loading} />}
              {recommendations && recommendations.items.length > 0 && (
                <MediaRow kicker="More like" title={recommendations.basedOn} items={recommendations.items} onPlay={handlePlay} isLoading={loading} />
              )}

              {(kenyaItems.length > 0 || africaItems.length > 0) && (
                <LuxChapter kicker="Close to home" title="Stories from here" note="Made in Kenya, and across Africa." />
              )}
              {kenyaItems.length > 0 && <MediaRow title="Made in Kenya" items={kenyaItems} onPlay={handlePlay} isLoading={loading} />}
              {africaItems.length > 0 && <MediaRow title="African stories" items={africaItems} onPlay={handlePlay} defaultType="movie" isLoading={loading} />}

              {/* A moment of scale before the long run of shelves. */}
              {spotlightItem && <SpotlightBand item={spotlightItem} onPlay={handlePlay} />}

              <LuxChapter kicker="The collection" title="The big screen" note="Award winners, crowd favourites, and series worth a weekend." />
              {awardDramas.length > 0 && <MediaRow title="Award-Winning Dramas" items={awardDramas} onPlay={handlePlay} defaultType="movie" isLoading={loading} />}
              <MediaRow title="Trending Now" items={trending} onPlay={handlePlay} isLoading={loading} />
              {sciFi.length > 0 && <MediaRow title="Sci-Fi Masterpieces" items={sciFi} onPlay={handlePlay} defaultType="movie" isLoading={loading} />}
              <MediaRow title="Popular Movies" items={movies} onPlay={handlePlay} defaultType="movie" isLoading={loading} />
              {bingeShows.length > 0 && <MediaRow title="Binge-Worthy Shows" items={bingeShows} onPlay={handlePlay} defaultType="tv" isLoading={loading} />}
              <MediaRow title="Popular Series" items={series} onPlay={handlePlay} defaultType="tv" isLoading={loading} />
            </div>
          </>
        );
      case 'movies':
        return <DiscoveryView type="movie" genres={movieGenres} onPlay={handlePlay} inList={(id) => myList.some((m) => m.id === id)} onToggleList={toggleMyList} />;
      case 'series':
        return <DiscoveryView type="tv" genres={tvGenres} onPlay={handlePlay} inList={(id) => myList.some((m) => m.id === id)} onToggleList={toggleMyList} />;
      case 'channels':
        return <FlowChannelsHost onPlay={handlePlay} />;
      case 'mylist':
        return myList.length === 0 ? (
          <EmptyState icon={Heart} illustration="list" title="Your list is empty"
            message="Press + on any movie or show to save it here and watch it later."
            actionLabel="Browse movies" onAction={() => navigate('movies')} />
        ) : (
          <MediaGrid title="My List" items={myList} onPlay={handlePlay} onRemove={toggleMyList} />
        );
      case 'continue':
        return <ContinueWatchingView onPlay={handlePlay} onBrowse={() => navigate('movies')} />;
      case 'search':
        return (
          <div className="pt-[calc(env(safe-area-inset-top)+7.5rem)] md:pt-24 px-4 md:px-12 max-w-7xl mx-auto pb-12 relative">
            <LuxGlow />
            <LuxHeader kicker={<><Search className="w-3.5 h-3.5" /> Sahrae · Discover</>} title="Search"
              meta={<span>Every film and series, and the people who make them</span>}
              right={<LuxSeg active={searchCategory} onChange={(c) => { haptics.tap(); setSearchCategory(c); }} items={[
                { id: 'media', label: 'Movies & Shows', icon: Film },
                { id: 'talent', label: 'Directors & Actors', icon: Users },
              ]} />} />

            {searchCategory === 'talent' ? (
              <TalentExplorer onPlay={handlePlay} />
            ) : (
              <>
                <SearchBox value={searchQuery} onSearch={handleSearch} />
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                  <h2 className="lux-h text-2xl">
                    {searchQuery ? `Results for "${searchQuery}"` : 'Discover'}
                  </h2>
                  
                  <div className="flex flex-wrap items-center gap-2">
                    <select 
                      value={searchType} 
                      onChange={(e) => {
                        genreWordRef.current = false;
                        const next = e.target.value as 'all' | 'movie' | 'tv';
                        setSearchType(next);
                        // A genre or sort the new type does not have is let go (Action is 28 for films, 10759 for series).
                        const list = next === 'tv' ? tvGenres : movieGenres;
                        if (searchGenre && !list.some((g) => g.id === searchGenre)) setSearchGenre(null);
                        if (next === 'tv' && searchSortBy === 'revenue.desc') setSearchSortBy('popularity.desc');
                      }}
                      className="lux-field text-sm font-semibold pl-4 py-2.5"
                    >
                      <option value="all">All Types</option>
                      <option value="movie">Movies</option>
                      <option value="tv">TV Series</option>
                    </select>

                    <select 
                      value={searchGenre || ''} 
                      onChange={(e) => { genreWordRef.current = false; setSearchGenre(e.target.value ? Number(e.target.value) : null); }}
                      className="lux-field text-sm font-semibold pl-4 py-2.5"
                    >
                      <option value="">All Genres</option>
                      {(searchType === 'tv' ? tvGenres : movieGenres).map(g => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>

                    <select 
                      value={searchSortBy} 
                      onChange={(e) => setSearchSortBy(e.target.value)}
                      className="lux-field text-sm font-semibold pl-4 py-2.5"
                    >
                      <option value="popularity.desc">Most Popular</option>
                      <option value="vote_average.desc">Highest Rated</option>
                      <option value="primary_release_date.desc">Newest Releases</option>
                      {searchType !== 'tv' && <option value="revenue.desc">Highest Grossing</option>}
                    </select>

                    <select 
                      value={searchYear} 
                      onChange={(e) => setSearchYear(e.target.value)}
                      className="lux-field text-sm font-semibold pl-4 py-2.5"
                    >
                      <option value="">Any Year</option>
                      {Array.from({ length: 30 }, (_, i) => new Date().getFullYear() - i).map(y => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>
                
                {searchLoading && filteredSearchResults.length === 0 ? <GridSkeleton /> : filteredSearchResults.length > 0 && <MediaGrid title="" items={filteredSearchResults} onPlay={handlePlay} />}
                {!searchLoading && filteredSearchResults.length === 0 && (
                  <div className="py-16 text-center">
                    <p className="text-white font-semibold">{searchQuery ? `Nothing found for "${searchQuery}"` : 'Search for a film, series or actor'}</p>
                    <p className="text-zinc-400 text-sm mt-1">{searchQuery ? 'Check the spelling, try the original title, or clear the filters.' : 'Or pick a genre, year or order above to browse.'}</p>
                  </div>
                )}
                
                {searchResults.length > 0 && (
                  <div className="mt-12 flex justify-center">
                    {hasMoreSearch ? (
                      <button
                        onClick={loadMoreSearchResults}
                        disabled={searchLoading}
                        className="lux-btn px-9 py-3.5"
                      >
                        {searchLoading ? (
                          <><div className="w-5 h-5 border-2 border-amber-950 border-t-transparent rounded-full animate-spin"></div> Loading…</>
                        ) : 'Load More'}
                      </button>
                    ) : (
                      <div className="text-zinc-500">No more results</div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        );
      case 'audio':
        return <AudioHubView onNav={navigate} />;
      case 'music':
        return <MusicView onNav={navigate} />;
      case 'podcasts':
        return <PodcastsView onNav={navigate} />;
      case 'audiobooks':
        return <AudiobooksView />;
      case 'settings':
        return <SettingsView onPlay={handlePlay} />;
      case 'me':
        return (
          <MeView myList={myList} onPlay={handlePlay} onRemove={removeProgress} navigate={navigate}
            progress={progress.map((p) => ({ mediaId: p.mediaId, mediaType: p.mediaType, season: p.season, episode: p.episode, item: p.item, position: p.position, duration: p.duration }))} />
        );
      case 'downloads':
        return <DownloadsView onPlay={handlePlay} />;
      case 'tv':
        return <LiveTVView />;
      case 'sports':
        return <SportsView />;
      default:
        return null;
    }
  };

  // The notifications (services/notify.ts): checked a little after opening,
  // every quarter of an hour, and when the app comes back to the front.
  const notifyInput = useRef({ myList, progress });
  notifyInput.current = { myList, progress };
  useEffect(() => {
    const run = () => { if (!document.hidden) void runNotifications(notifyInput.current as unknown as RunInput); };
    const first = window.setTimeout(run, 12_000);
    const every = window.setInterval(run, 15 * 60_000);
    document.addEventListener('visibilitychange', run);
    window.addEventListener(FOLLOWS_CHANGED, run);
    return () => { window.clearTimeout(first); window.clearInterval(every); document.removeEventListener('visibilitychange', run); window.removeEventListener(FOLLOWS_CHANGED, run); };
  }, []);
  // A notification was chosen, in the bell or on the device: go to what it is about.
  useEffect(() => {
    const open = (e: Event) => {
      const n = ((e as CustomEvent).detail || {}) as { kind?: string; mediaId?: number; mediaType?: 'movie' | 'tv'; eventId?: string; title?: string };
      if (n.kind === 'sport') { askForMatch(n.eventId, n.title || ''); setActiveTab('sports'); setMenuTab('sports'); return; }
      if (n.mediaId && n.mediaId > 0) handlePlay(n.mediaId, n.mediaType === 'tv' ? 'tv' : 'movie', true);
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Shared navigation handler for the sidebar, bottom tabs, and top bar.
  const navigate = (tab: string) => {
    haptics.tap();
    setMenuTab(tab);
    // Where this section was left, for when it comes back.
    keptScreens.current.scroll.set(keptScreens.current.last, window.scrollY);
    startTransition(() => {
      setActiveTab(tab);
      if (tab !== 'search') setSearchQuery('');
    });
  };

  // What a paired phone may ask this screen to do (services/remote.ts). Kept
  // current every render, so a command always reaches today's handlers.
  setScreenHandlers({ play: handlePlay, search: handleSearch, navigate });
  // A watch-party guest opens what the host is playing, on the host's server.
  // The server is asked for twice because the player may still be opening.
  setRoomOpener((now) => {
    handlePlay(now.id, now.type, false, false, now.s, now.e);
    for (const ms of [900, 2500]) setTimeout(() => window.dispatchEvent(new CustomEvent('sahrae:room-server', { detail: now.server })), ms);
  });
  // A TV is always ready for a phone: the code is there the moment it is asked for.
  useEffect(() => { if (isTelevision()) startScreen(); }, []);


  /** The section on screen, drawn now, and the kept ones exactly as they were last drawn. */
  const screens = (): [string, ReactNode][] => {
    if (!introShown) return [[activeTab, null]];
    const k = keptScreens.current;
    k.order = keepAfter(k.order, activeTab, keepLimit((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0, isTelevision()));
    k.made.set(activeTab, renderContent());
    for (const t of [...k.made.keys()]) if (!k.order.includes(t)) { k.made.delete(t); k.scroll.delete(t); }
    // Always in the same order on the page: moving one would rebuild its pictures.
    return [...k.order].sort().map((t) => [t, k.made.get(t)]);
  };

  const renderAppLayout = () => {
    if (partyGuest) return <PartyGuest code={partyGuest} />;
    if (authLoading) {
      // The very first thing anyone sees. A branded wordmark reads as "the app
      // is starting" where a bare spinner reads as "something is stuck".
      return (
        <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center gap-6">
          <h1 className="brand-mark text-3xl font-black tracking-tighter animate-in fade-in zoom-in-95 duration-500">
            <span className="text-gold">SAHRAE</span>
          </h1>
          <div className="w-40 h-0.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-amber-300 to-amber-600 animate-[sahrae-boot-sweep_1.3s_ease-in-out_infinite]" />
          </div>
        </div>
      );
    }

    // Sahrae needs an account: nothing plays until someone is signed in.
    if (!user) return <SignInGate />;
    if (recovering) return <NewPasswordSheet />;

    if (!activeProfile) {
      return <ProfileSelection />;
    }

    return (
      <div className="aurora-bg isolate min-h-screen text-zinc-50 font-sans selection:bg-amber-500/30 transition-colors duration-300">
        {synced
          ? <SplashIntro onShown={() => setIntroShown(true)} name={activeProfile.name} profileId={activeProfile.id} />
          : <div className="fixed inset-0 z-[200]" style={{ background: '#050302' }} aria-hidden />}
        <RemotePanel />
        <WatchParty />
        <PartyHost />
        <MoveFromSpotify />
        {!appOnboarded && <Onboarding onDone={finishOnboarding} />}
        {/* Ambient cinematic glow field — viewport-fixed, above the base canvas
            but behind all content (root is `isolate` so -z stays contained). */}
        <div className="aurora-glow pointer-events-none fixed inset-0 -z-10" aria-hidden="true" />
        {/* ── Spotify-style shell: left sidebar (desktop) + bottom tabs (mobile) ── */}
        {/* The menu runs along the top on the TV (owner, 2026-12-10) and, the same, on laptops and
            tablets (owner, 2026-12-11: "the sidebar is no longer there ... same as the one on the TV").
            Phones keep their bottom tabs. */}
        {(isTelevision() || wide) && <TvTopNav activeTab={menuTab} setActiveTab={navigate} />}
        <BottomTabBar activeTab={menuTab} setActiveTab={navigate} />

        {/* Main column shifts right of the sidebar on desktop; pads for the
            bottom tab bar + mini player on mobile. */}
        <div className="tv-shell">
          <Navbar
            activeTab={activeTab}
            setActiveTab={navigate}
            onSearch={handleSearch}
            onPlay={handlePlay}
          />

          <main className="pb-28 md:pb-0">
            {/* The new section draws at once and swings in from depth (index.css
                .tab-in, 2026-11-17). Its transform lasts only the swing (fill:
                backwards), so fixed overlays inside it (the Sports player) are
                anchored to the screen once it has arrived. */}
            {screens().map(([tab, made]) => (
              <div key={tab} data-tab={tab} className={tab === activeTab ? 'tab-in' : 'tab-kept'} aria-hidden={tab === activeTab ? undefined : true}>
                <Suspense fallback={<div className="min-h-screen" aria-hidden />}>{made}</Suspense>
              </div>
            ))}
          </main>
        </div>

        <PlayerHost />
        <NotifyAskHost shown={introShown} />
        
        {isTelevision() ? <TvFocusPreview /> : <HoverPreview />}
        {isTelevision() && <MusicKeepAwake />}
        <GlobalAudioPlayer />
        <MusicPlayer />
        <PodcastProgressTracker />
        <AddToPlaylistSheet />
      </div>
    );
  };

  return (
    <>
      <AnimatePresence>
      </AnimatePresence>
      {renderAppLayout()}
      {/* Above everything, the sign-in screen included: the legal pages and the privacy choice. */}
      <LegalCenter />
      <ConsentBanner />
    </>
  );
}
