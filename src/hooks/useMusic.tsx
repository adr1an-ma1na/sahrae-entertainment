import { createContext, useContext, useState, useRef, useEffect, useSyncExternalStore, ReactNode } from 'react';
import { notePlayed } from '../services/musicLibrary';
import { loadTaste, saveTaste, recordListen } from '../services/taste';
import { Track, ytmusic } from '../services/ytmusic';
import { rateFor, rateKind, keepRate } from '../services/listenRate';
import { songRadio, diverseSample } from '../services/recommend';
import { haptics } from '../services/haptics';
import { downloads } from '../services/downloads';
import { attachEq, applyWebEq, resumeEq } from '../services/eqWeb';
import { loadEq, EQ_CHANGE } from '../services/eq';
import { cleanTrackText } from '../services/trackText.ts';
import { songKey } from '../services/tasteHome';
import { sameTrack, uniqueTracks } from '../services/sameTrack';
import { resolveYt, resolveForPlay, isRefused, noteRefused, prefetchMatches, asTrack } from '../services/resolveYt';
import { stuckStep, stallStep, saysRefused, saysCut, cutStep } from '../services/playRace';
import { afterSkip, wasSkipped } from '../services/stationCore';
import { isDataSaver } from '../services/dataSaver';
import { artistKey } from '../services/taste';
import { upNext } from '../services/upNext';
import { songBase, isVersion, dealQueue, onePerPlay, shuffled } from '../services/curate';
import { hifiWanted, hifiSrc, hifiState, prefetchHifi, hifiAvailable } from '../services/hifiAudio';
/** How long a song waits for Sahrae's own engine before starting in YouTube's player instead. */
export const HIFI_WAIT_MS = 1200;
import { Capacitor } from '@capacitor/core';
import { musicVideoFor, knownVideo } from '../services/musicVideo.ts';
import { logPlay, readLog } from '../services/recap.ts';
import { LIBRARY_SYNCED } from '../services/cloudSync';
import { indexLibrary, nextSegment, newDjState, noteResult, topArtists, djKey, type DjKind, type DjState, type DjSong, type DjFresh, type DjSegment, type DjStyle } from '../services/djCore';
import { djDiscoveries, djWorldDiscoveries, djStyleNow, saveDjStyle, djSay, djQuiet, djVoiceOn } from '../services/dj';
import { loadPicks } from '../services/sautiMixes';

/** How a handover ended: 'still' is a "video" that is only the song's cover. */
type Handed = 'ok' | 'refused' | 'late' | 'dropped' | 'still';

type Repeat = 'off' | 'one' | 'all';

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  tracks: Track[];
}

interface MusicCtx {
  queue: Track[];
  index: number;
  current: Track | null;
  isPlaying: boolean;
  duration: number;
  shuffle: boolean;
  repeat: Repeat;
  expanded: boolean;
  buffering: boolean;
  active: boolean;
  /** True when audio runs through our <audio> element, so the EQ can reach it.
   *  False for YouTube iframe playback, where the audio never enters this page. */
  eqReachable: boolean;
  /** Why the current item would not play. Null when nothing is wrong. */
  playbackError: string | null;
  clearPlaybackError: () => void;
  autoplay: boolean;
  toggleAutoplay: () => void;
  queueSource: string;
  /** startAt: seconds into the first song (a podcast or book resuming), applied as it loads. */
  playQueue: (tracks: Track[], startIndex?: number, source?: string, startAt?: number) => void;
  /** Play these in one random order, shuffle on: each song once. */
  playShuffled: (tracks: Track[], source?: string) => void;
  addToQueue: (t: Track) => void;
  playNext: (t: Track) => void;
  /** Into Up next after the first `after` songs waiting (Party Mode: guests' songs in the order they came). */
  insertInQueue: (t: Track, after: number) => void;
  startRadio: (seed: Track) => void;
  removeFromQueue: (i: number) => void;
  jumpTo: (i: number) => void;
  toggle: () => void;
  stop: () => void;
  next: () => void;
  prev: () => void;
  seek: (sec: number) => void;
  setRate: (n: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleLike: (t: Track) => void;
  isLiked: (t: Track | string) => boolean;
  likedTracks: Track[];
  setExpanded: (v: boolean) => void;
  /** Show the music video instead of the artwork (YouTube-backed tracks only). */
  videoMode: boolean;
  /** remember=false: for this play only (a music video or video episode chosen to watch). */
  setVideoMode: (v: boolean, remember?: boolean) => void;
  /** The current track has a video to show — false for podcast audio files. */
  canShowVideo: boolean;
  /** In Video mode: whether there is a moving picture (the music video) or only the cover, when the visualiser shows. */
  songVideo: 'looking' | 'video' | 'none';
  /** Now Playing registers the element the video should cover. */
  setVideoSlot: (el: HTMLElement | null) => void;
  /** Load YouTube's player now, empty, so the first song switches into it at once (Music opened). */
  warmPlayer: () => void;
  /** Load this song in the standby player, muted and buffered, so choosing it starts it at once.
   *  `now`: start straight away (a finger is on it) rather than after the pointer settles. */
  preloadTrack: (t: Track, now?: boolean) => void;
  /** The Video switch is about to be pressed: its video waits, buffered. */
  warmVideo: () => void;
  setVideoCovered: (covered: boolean) => void;
  /** Sauti DJ (djCore.ts): the run playing now and why, while the DJ plays. */
  dj: { title: string; line: string; kind: DjKind } | null;
  /** Start the DJ. False when the library has nothing it can play yet. */
  startDj: (style?: DjStyle) => Promise<boolean>;
  /** How the DJ's set leans (djCore DJ_STYLES); changing it while the DJ plays re-plans what comes next. */
  djStyle: DjStyle;
  setDjStyle: (style: DjStyle) => void;
  /** Another kind of run, now. */
  djSwitch: () => void;
  // Library
  playlists: Playlist[];
  recentlyPlayed: Track[];
  // Cold-start taste (from first-run onboarding) — seeds the recommender before
  // there's any listening history, so Sauti is personal from the first open.
  tasteSeeds: Track[];
  onboarded: boolean;
  addTasteSeeds: (tracks: Track[]) => void;
  completeOnboarding: () => void;
  createPlaylist: (name: string) => string;
  importPlaylist: (name: string, tracks: Track[]) => string;
  deletePlaylist: (id: string) => void;
  renamePlaylist: (id: string, name: string) => void;
  addToPlaylist: (id: string, track: Track) => void;
  removeFromPlaylist: (id: string, trackId: string) => void;
  // Add-to-playlist sheet
  addSheetTrack: Track | null;
  openAddSheet: (t: Track) => void;
  closeAddSheet: () => void;
  // Spotify features
  sleepTimer: number;
  setSleepTimer: (sec: number) => void;
  crossfade: number;
  setCrossfade: (sec: number) => void;
  reorderQueue: (startIndex: number, endIndex: number) => void;
  clearQueue: () => void;
}

const Ctx = createContext<MusicCtx | undefined>(undefined);

/**
 * The playing second, kept apart from the music context (owner, 2026-12-09: "when scrolling
 * up and down in the music section there is a lag"). YouTube reports the time several times
 * a second; as context state, each report redrew every screen that uses music (all of Music,
 * the sidebar, Podcasts, Downloads...) mid-scroll. Only what shows the time subscribes now,
 * through useMusicPosition().
 */
/** The commands that drop YouTube's captions (see services/ytCaptions). */
const CC_OFF: [string, unknown[]][] = [['setOption', ['captions', 'track', {}]], ['unloadModule', ['captions']], ['unloadModule', ['cc']]];
const posStore = { t: 0, subs: new Set<() => void>() };
function publishPosition(t: number) {
  if (t === posStore.t) return;
  posStore.t = t;
  posStore.subs.forEach((f) => f());
}
const subscribePosition = (f: () => void) => { posStore.subs.add(f); return () => { posStore.subs.delete(f); }; };
/** The playing second; re-renders only the component that asks. */
export function useMusicPosition(): number {
  return useSyncExternalStore(subscribePosition, () => posStore.t, () => 0);
}
const LIKED_KEY = 'sahrae.music.liked.v1';
const PL_KEY = 'sahrae.music.playlists.v1';
const QUEUE_KEY = 'sahrae.music.queue.v1';
const RECENT_KEY = 'sahrae.music.recent.v1';
const SEEDS_KEY = 'sahrae.music.tasteSeeds.v1';
const ONBOARD_KEY = 'sahrae.music.onboarded.v1';
const loadLS = <T,>(k: string, fb: T): T => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : fb; } catch { return fb; } };

/**
 * Saved history — likes, recently played, playlists — was written before titles
 * were cleaned, so it holds "RemaVEVO" and "&#39;". It feeds the personal mixes,
 * which is how "WizkidVEVO & similar" reached the Music home, and it grouped one
 * artist under two names. Cleaning on load repairs it in place; cleanTrackText is
 * idempotent, so already-clean entries pass through unchanged. Only podcast-free
 * tracks are touched — an episode's title is the show's, not a song's.
 */
const cleanSaved = (list: Track[]): Track[] =>
  Array.isArray(list) ? list.map((t) => (t && !t.audioUrl ? { ...t, ...cleanTrackText(t.title, t.artist) } : t)) : [];
const saveLS = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

// Media hosts that refuse CORS, so their audio must skip the EQ element.
// Seeded with the ones measured on 2026-10-27; learned and persisted after that.
const NO_CORS_KEY = 'sahrae.audio.noCorsHosts.v1';
const hostOf = (u: string) => { try { return new URL(u).hostname; } catch { return ''; } };
const noCorsHosts = (() => {
  const set = new Set<string>(['anchor.fm', 'hearthis.at', 'stitcher.simplecastaudio.com', 'rsv.simplecastaudio.com']);
  for (const h of loadLS<string[]>(NO_CORS_KEY, [])) set.add(h);
  const add = set.add.bind(set);
  set.add = (h: string) => { if (h && !set.has(h)) { add(h); saveLS(NO_CORS_KEY, [...set].slice(-200)); } return set; };
  return set;
})();

// Music in other apps (Android): MainActivity sets window.__sahraeAway while
// Sahrae is off screen, since the page is kept believing it is visible. Lines
// for the music report (Profile → Music report) go to /__bglog.
const isAway = () => !!(window as unknown as { __sahraeAway?: boolean }).__sahraeAway;
const weakDevice = () => document.documentElement.classList.contains('low-gfx');
/** Under about 2 GB: one player only, whatever is open. */
const tinyMemory = () => ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) < 2;
/** Room for a third player while Now Playing is open: the song, the next song, and this song's other version. */
const roomy = () => !weakDevice() && ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) >= 4;
const bgLog = (s: string) => {
  if (Capacitor.isNativePlatform()) fetch(`https://localhost/__bglog?add=${encodeURIComponent(s)}`).catch(() => {});
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const YT_STATE: Record<number, string> = { [-1]: 'not started', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'ready' };

/* eslint-disable @typescript-eslint/no-explicit-any */
let apiLoading = false;
function loadYT(): Promise<any> {
  return new Promise((resolve) => {
    const w = window as any;
    if (w.YT && w.YT.Player) { resolve(w.YT); return; }
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(w.YT); };
    if (!apiLoading) {
      apiLoading = true;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    }
  });
}

export function MusicProvider({ children }: { children: ReactNode }) {
  const playerRef = useRef<any>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<string | null>(null);
  const loadedIdRef = useRef<string | null>(null);
  const extendingRef = useRef<string | null>(null);
  // Offline playback: a downloaded track plays from this local <audio> element
  // instead of the YouTube IFrame. Streaming is untouched when not local.
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const usingLocalRef = useRef(false);
  // The tracking URL to retry with if the unwrapped direct URL is refused, and a
  // flag so we only ever fall back once per track rather than looping.
  const altSrcRef = useRef<string | null>(null);
  // The EQ-processed element and a plain one for hosts that refuse CORS (see
  // the audio effect). audioElRef points at whichever is playing.
  const eqElRef = useRef<HTMLAudioElement | null>(null);
  const plainElRef = useRef<HTMLAudioElement | null>(null);
  // Latest control fns + live position, for the OS MediaSession handlers (which
  // are registered once but must always act on current state).
  const ctrlRef = useRef<{ next: () => void; prev: () => void; stop: () => void; seek: (s: number) => void }>({ next: () => {}, prev: () => {}, stop: () => {}, seek: () => {} });
  const liveRef = useRef({ position: 0, duration: 0 });
  // The song playing and how long it was actually heard, for the taste profile, the
  // month's recap and skips. Seconds are counted as the clock moves forward in small
  // steps, so a seek near the end is not a full listen (QA 2026-12-10). A song the
  // DJ switched away from is neither a listen nor a skip (neutral).
  const djStartingRef = useRef<object | null>(null);
  // The queue as it was when Sahrae last closed, put back paused (QA: a reload lost it).
  // Its song is not loaded until Play, so nothing starts on its own.
  const restoredRef = useRef<string | null>(null);
  // Where the next song to load should start (a podcast or a book resuming), applied by
  // the load itself, not by a timer that guessed when the source would be ready (QA).
  const startAtRef = useRef<{ id: string; at: number } | null>(null);
  const takeStartAt = (id: string) => { const s = startAtRef.current; if (!s || s.id !== id) return 0; startAtRef.current = null; return s.at > 1 ? s.at : 0; };
  const listenRef = useRef<{ t: Track | null; heard: number; last: number; neutral?: boolean }>({ t: null, heard: 0, last: -1 });

  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  // Playback failures used to be swallowed: the <audio> element had no error
  // listener and a YouTube error silently skipped to the next track. Both looked
  // identical to "nothing happened", which is the worst thing a player can do.
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const curIdRef = useRef<string | undefined>(undefined);
  const setPosition = (t: number) => {
    liveRef.current.position = t;
    const l = listenRef.current;
    if (l.t && l.t.id === curIdRef.current) {
      const step = t - l.last;
      if (l.last >= 0 && step > 0 && step <= 3) l.heard += step;
      l.last = t;
    }
    publishPosition(t);
  };
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>('off');
  const repeatRef = useRef<Repeat>('off'); repeatRef.current = repeat;
  const wantRateRef = useRef(1);
  const rateSetRef = useRef('');
  const fadedRef = useRef(false);
  const [expanded, setExpanded] = useState(false);

  // ── Song / Video ──────────────────────────────────────────────────────────
  // The music already plays through a YouTube embed — the SAME video id, held
  // at 1×1 pixel. Video mode does not start a second stream: it moves that one
  // player over a slot in Now Playing. An iframe reloads if it is re-parented
  // in the DOM, so the player never moves; its fixed container is repositioned
  // to cover the slot instead. Same element, same playback position, no reload,
  // no second buffer, no audio drift.
  /** A panel is open over Now Playing: the video must not float above it. */
  const [videoCovered, setVideoCovered] = useState(false);
  const videoModeRef = useRef(false);
  const [videoMode, setVideoModeState] = useState<boolean>(() => {
    try { return localStorage.getItem('sahrae.music.videoMode.v1') === '1'; } catch { return false; }
  });
  videoModeRef.current = videoMode;
  // Watching one music video or video episode is for that play (QA, 2026-12-10): it used
  // to be saved as the listener's choice, so every later song opened as a video.
  const videoOnceRef = useRef(false);
  const setVideoMode = (v: boolean, remember = true) => {
    setVideoModeState(v);
    videoModeRef.current = v;
    videoOnceRef.current = v && !remember;
    if (remember) { try { localStorage.setItem('sahrae.music.videoMode.v1', v ? '1' : '0'); } catch { /* storage unavailable */ } }
    // The change itself is made in the Song / Video effect below, for either engine: the
    // sound playing now goes on until the other one is really playing at the same moment.
  };
  // Play the current song again through whichever engine now applies, from where it was.
  const reloadCurrentRef = useRef<() => void>(() => {});
  const [videoSlot, setVideoSlot] = useState<HTMLElement | null>(null);
  const playerHostRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  // Mirrors usingLocalRef into render, so the EQ panel can say plainly when the
  // sliders cannot affect the current source instead of pretending they do.
  const [eqReachable, setEqReachable] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const [queueSource, setQueueSource] = useState('');
  // Sauti DJ: its session (what it has played, what it learnt) and the run now playing.
  const [dj, setDj] = useState<{ title: string; line: string; kind: DjKind } | null>(null);
  const djRef = useRef<{ state: DjState; songs: Map<string, DjSong>; fresh: DjFresh[]; seg: Map<string, DjSegment>; said: Set<string> } | null>(null);
  const duckRef = useRef<(on: boolean) => void>(() => {});
  // The song's own loudness, 0 to 1: crossfade lowers it over a song's last seconds.
  const levelRef = useRef<(v: number) => void>(() => {});
  const [likedTracks, setLikedTracks] = useState<Track[]>(() => {
    try { return uniqueTracks(cleanSaved(JSON.parse(localStorage.getItem(LIKED_KEY) || '[]'))); } catch { return []; }
  });
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    loadLS<Playlist[]>(PL_KEY, []).map((pl) => ({ ...pl, tracks: cleanSaved(pl.tracks) })));
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() => cleanSaved(loadLS<Track[]>(RECENT_KEY, [])));
  const [tasteSeeds, setTasteSeeds] = useState<Track[]>(() => cleanSaved(loadLS<Track[]>(SEEDS_KEY, [])));
  const [onboarded, setOnboarded] = useState<boolean>(() => loadLS<boolean>(ONBOARD_KEY, false));
  const [addSheetTrack, setAddSheetTrack] = useState<Track | null>(null);
  // Another device changed the library (cloudSync merged it in): read it again, in place.
  useEffect(() => {
    const onSync = (e: Event) => {
      const keys = (e as CustomEvent<string[]>).detail || [];
      if (keys.includes(PL_KEY)) setPlaylists(loadLS<Playlist[]>(PL_KEY, []).map((pl) => ({ ...pl, tracks: cleanSaved(pl.tracks) })));
      if (keys.includes(LIKED_KEY)) setLikedTracks(cleanSaved(loadLS<Track[]>(LIKED_KEY, [])));
      if (keys.includes(RECENT_KEY)) setRecentlyPlayed(cleanSaved(loadLS<Track[]>(RECENT_KEY, [])));
      if (keys.includes(SEEDS_KEY)) setTasteSeeds(cleanSaved(loadLS<Track[]>(SEEDS_KEY, [])));
    };
    window.addEventListener(LIBRARY_SYNCED, onSync);
    return () => window.removeEventListener(LIBRARY_SYNCED, onSync);
  }, []);

  // Spotify Playback States
  const [crossfade, setCrossfadeState] = useState<number>(() => {
    // Off unless chosen (QA, 2026-12-10), as on Spotify.
    try { return Number(localStorage.getItem('sahrae.music.crossfade') || '0'); } catch { return 0; }
  });
  const [sleepTimer, setSleepTimer] = useState<number>(0);

  const setCrossfade = (sec: number) => {
    setCrossfadeState(sec);
    try { localStorage.setItem('sahrae.music.crossfade', String(sec)); } catch { /* ignore */ }
  };

  // Sleep timer countdown
  useEffect(() => {
    if (sleepTimer <= 0) return;
    const interval = setInterval(() => {
      setSleepTimer((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          try {
            if (usingLocalRef.current) audioElRef.current?.pause();
            else playerRef.current?.pauseVideo?.();
            setIsPlaying(false);
          } catch { /* ignore */ }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [sleepTimer]);

  const current = queue[index] || null;
  const liveCurrentRef = useRef<Track | null>(null); liveCurrentRef.current = current;
  const queueSourceRef = useRef(''); queueSourceRef.current = queueSource;
  // The speed for what is up now (services/listenRate.ts): worked out once per track,
  // used by the file player as it loads and by YouTube as the video starts.
  const rateKeyRef = useRef('');
  { const k = (current?.id || '') + '|' + queueSource;
    if (rateKeyRef.current !== k) { rateKeyRef.current = k; wantRateRef.current = rateFor(rateKind(current, queueSource)); rateSetRef.current = ''; } }

  // Track recently played (most recent first, de-duped, capped).
  useEffect(() => {
    const c = queue[index];
    // How far the song before got: played through, or skipped (taste.ts). A song
    // that never started (a catalogue song becoming its YouTube match) counts as neither.
    const before = listenRef.current;
    if (before.t && !before.t.isPodcast && !before.neutral) {
      const heard = Math.round(before.heard);
      saveTaste(recordListen(loadTaste(), before.t.artist, heard, before.t.duration || 0));
      // The month's own log, for "Your month in Sauti" (recapCore.ts).
      if (heard > 0) logPlay({ at: Date.now(), artist: before.t.artist, title: before.t.title, art: before.t.artwork, secs: heard, dur: before.t.duration || 0 });
      // The DJ learns which kinds of run this listener stays for (djCore.noteResult).
      const djSeg = djRef.current?.seg.get(djKey(before.t.artist, before.t.title));
      if (djSeg && heard > 0) {
        const k = djKey(before.t.artist, before.t.title);
        noteResult(djRef.current!.state, djSeg.fresh.includes(k) ? 'new' : djSeg.kind, wasSkipped(heard, before.t.duration || 0));
      }
      // A quick skip: the station plays that artist later, or not again (stationCore.afterSkip).
      if (wasSkipped(heard, before.t.duration || 0)) {
        const k = artistKey(before.t.artist);
        const times = (sessionSkipsRef.current.get(k) || 0) + 1;
        sessionSkipsRef.current.set(k, times);
        const at = index, skippedArtist = before.t.artist;
        setQueue((prev) => {
          const next = afterSkip(prev.slice(at + 1), skippedArtist, times);
          return next.length === prev.length - at - 1 && next.every((t, i) => t === prev[at + 1 + i]) ? prev : [...prev.slice(0, at + 1), ...next];
        });
      }
    }
    listenRef.current = { t: c || null, heard: 0, last: -1 };
    if (!c || restoredRef.current === c.id) return; // put back after a reload, not played yet
    // Every play teaches the catalogue which genres this listener is into.
    notePlayed(c);
    setRecentlyPlayed((prev) => {
      // The same song under another id (its catalogue copy) is the same play.
      const key = songKey(c.artist, c.title);
      const nextList = [c, ...prev.filter((t) => t.id !== c.id && songKey(t.artist, t.title) !== key)].slice(0, 40);
      saveLS(RECENT_KEY, nextList);
      return nextList;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  // Library mutations
  // Two playlists never share a name: the second becomes "Name (2)" (QA).
  const freeName = (name: string, list: Playlist[], except?: string) => {
    const base = name.trim();
    const taken = new Set(list.filter((p) => p.id !== except).map((p) => p.name.trim().toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let k = 2; ; k++) { const n = `${base} (${k})`; if (!taken.has(n.toLowerCase())) return n; }
  };
  const createPlaylist = (name: string): string => {
    const p: Playlist = { id: `pl_${Date.now()}`, name: name.trim() || 'New Playlist', createdAt: Date.now(), tracks: [] };
    setPlaylists((prev) => { const n = [{ ...p, name: freeName(p.name, prev) }, ...prev]; saveLS(PL_KEY, n); return n; });
    return p.id;
  };
  /**
   * Create a playlist with its tracks in one shot — used by the YouTube import.
   * Doing this via createPlaylist + addToPlaylist per track would fire a haptic
   * buzz and a localStorage write for every one of them, which on a 200-song
   * playlist is 200 of each. Dedupes on the way in and returns the new id.
   */
  const importPlaylist = (name: string, tracks: Track[]): string => {
    const seen = new Set<string>();
    const unique = tracks.filter((t) => t.id && !seen.has(t.id) && seen.add(t.id));
    const p: Playlist = { id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: name.trim() || 'Imported Playlist', createdAt: Date.now(), tracks: unique };
    setPlaylists((prev) => { const n = [p, ...prev]; saveLS(PL_KEY, n); return n; });
    haptics.tap();
    return p.id;
  };
  const deletePlaylist = (id: string) => setPlaylists((prev) => { const n = prev.filter((p) => p.id !== id); saveLS(PL_KEY, n); return n; });
  const renamePlaylist = (id: string, name: string) => setPlaylists((prev) => { const n = prev.map((p) => (p.id === id && name.trim() ? { ...p, name: freeName(name, prev, id) } : p)); saveLS(PL_KEY, n); return n; });
  const addToPlaylist = (id: string, track: Track) => {
    haptics.tap();
    setPlaylists((prev) => {
      const n = prev.map((p) => (p.id === id && !p.tracks.some((t) => sameTrack(t, track)) ? { ...p, tracks: [...p.tracks, track] } : p));
      saveLS(PL_KEY, n);
      return n;
    });
  };
  const removeFromPlaylist = (id: string, trackId: string) => setPlaylists((prev) => { const n = prev.map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p)); saveLS(PL_KEY, n); return n; });
  const openAddSheet = (t: Track) => setAddSheetTrack(t);
  const closeAddSheet = () => setAddSheetTrack(null);

  // Merge onboarding / discovery picks into the taste-seed pool (deduped, capped).
  const addTasteSeeds = (tracks: Track[]) => {
    setTasteSeeds((prev) => {
      const seen = new Set(prev.map((t) => t.id));
      const merged = [...prev];
      for (const t of tracks) { if (t && !seen.has(t.id)) { seen.add(t.id); merged.push(t); } }
      const capped = merged.slice(0, 40);
      saveLS(SEEDS_KEY, capped);
      return capped;
    });
  };
  const completeOnboarding = () => { setOnboarded(true); saveLS(ONBOARD_KEY, true); };

  // ── transport (fresh closures kept on refs so the YT callbacks see latest state) ──
  const next = () => {
    if (!queue.length) return;
    haptics.tap();
    // The queue is already in its shuffled order (dealQueue): next is simply the next.
    let ni = index + 1;
    if (ni >= queue.length) {
      if (repeat !== 'all') { playerRef.current?.pauseVideo?.(); return; }
      ni = 0;
      // Every song has had its turn. A new deal for the next round, this one not first.
      if (shuffle && queue.length > 1) {
        const round = shuffled(queue.filter((_, i) => i !== index));
        setQueue([...round, queue[index]]);
      }
    }
    setIndex(ni);
  };
  const handleEnded = () => {
    if (repeat === 'one') { playerRef.current?.seekTo?.(0, true); playerRef.current?.playVideo?.(); return; }
    next();
  };
  const endedRef = useRef(handleEnded); endedRef.current = handleEnded;
  const skipRef = useRef(next); skipRef.current = next;

  // ── Songs in other apps. Android can still stop a song's video while Sahrae
  //    is off screen. wantPlayRef is what the listener last asked for (every
  //    play, pause and track change goes through the player shim below), so a
  //    pause nobody asked for is undone, and a song that sits unstarted or
  //    stuck is nudged and then reloaded where it was. Only while away. ──
  const wantPlayRef = useRef(false);
  const ytIdRef = useRef('');
  // Switching songs inside the loaded player (owner, 2026-11-19: "taking time to
  // start, need it instant"): 0.7 s against about 2 s for reloading YouTube's
  // whole player page with each song. Measured on the website; the Android app
  // once refused it, so a switch that has not started in 2.5 s reloads the page
  // as before, and this session stops trying.
  const frameReadyRef = useRef(false);
  const inPlaceRef = useRef<boolean>((() => { try { return sessionStorage.getItem('sahrae.yt.inplace') !== '0'; } catch { return true; } })());
  const reportedIdRef = useRef<string | null>(null);
  const ccOffRef = useRef<string | null>(null);
  const switchTimerRef = useRef<number>(0);
  const warmPlayerRef = useRef<() => void>(() => {});
  const hushRef = useRef<() => void>(() => {});
  const captionsOffRef = useRef<string | null>(null);
  // Two YouTube players (owner, 2026-11-19: "the sound … from 1.5 s to 0.3 s"):
  // the one playing, and a standby that loads the song most likely next, muted,
  // buffers it and waits at its start. Choosing that song swaps them: the sound
  // starts from what is already buffered instead of YouTube connecting first.
  const preloadRef = useRef<(id: string) => void>(() => {});
  const preloadTimerRef = useRef<number>(0);
  const framesRef = useRef<{ active: () => HTMLIFrameElement; standby: () => HTMLIFrameElement } | null>(null);
  // Song to video and back with no gap (owner, 2026-12-29: "there should be no delay the
  // song can still be playing"): the other version loads muted in the standby player while
  // this one plays on, is brought to the same moment, and only then do they change places.
  const handoverRef = useRef<(id: string, done: (how: Handed) => void, picture?: boolean) => void>(() => {});
  // Uploads found to be only the song's cover: right to listen to, wrong to watch.
  const stillsRef = useRef(new Set<string>());
  // The song whose sound is in an engine now (loadedIdRef is set before it gets there).
  const engineRef = useRef('');
  const dropHandoverRef = useRef<() => void>(() => {});
  // When the song's clock last moved, and what was tried since (playRace stallStep).
  const stallRef = useRef<{ pos: number; at: number; tries: number; id: string; moved?: number }>({ pos: -1, at: 0, tries: 0, id: '' });
  const cmdStall = (pos: number) => { playerRef.current?.seekTo?.(pos + 0.1); playerRef.current?.playVideo?.(); };
  // Another upload taking over a song part-way: from where it was, and not the one that stopped.
  const resumeAtRef = useRef(0);
  // Times YouTube cut this song's stream off with no good stretch of playing in between (playRace cutStep).
  const cutRef = useRef({ id: '', n: 0, at: 0, pos: 0 });
  const lateRef = useRef('');
  const lateNextRef = useRef<() => void>(() => {});
  const skipUploadRef = useRef<string | null>(null);
  // A video YouTube would not play here, after it was given to the player: the song goes on.
  const videoRefusedRef = useRef<(id: string) => void>(() => {});
  const [frameSwap, setFrameSwap] = useState(0);
  // Quick skips this session, per artist (stationCore: the station learns).
  const sessionSkipsRef = useRef(new Map<string, number>());
  // The song last told to play after it sat unstarted (once per song).
  const nudgedRef = useRef<string | null>(null);
  const ytStateRef = useRef(-1);
  /** Now Playing is open: a weak device too keeps the song's other version in a second player. */
  const twoPlayersRef = useRef(false);
  const freeStandbyRef = useRef<() => void>(() => {});
  const followRef = useRef<() => void>(() => {});
  const preloadOtherRef = useRef<(id: string) => void>(() => {});
  const freeOtherRef = useRef<() => void>(() => {});
  /** The version in the standby belongs to the song playing: it waits at the moment being heard, not the start. */
  const standbyAtRef = useRef<string | null>(null);
  const refusedAheadRef = useRef<(id: string) => void>(() => {});
  const ytStateAtRef = useRef(0);
  const undoneRef = useRef(0);
  const titleRef = useRef('');
  titleRef.current = queue[index]?.title || '';

  // ── Hidden YouTube player via a PLAIN EMBED + postMessage ──
  // The IFrame API (YT.Player) loads but refuses to play on the Capacitor
  // https://localhost origin (0:00). A plain /embed/ iframe plays reliably (it's
  // what the podcast "Watch" uses), so we drive that directly with postMessage.
  // `playerRef.current` is a SHIM exposing the same methods the rest of the code
  // already calls (loadVideoById / playVideo / pauseVideo / seekTo / getCurrentTime
  // / getDuration), so no other call site changes.
  useEffect(() => {
    const A = document.getElementById('sahrae-yt') as HTMLIFrameElement | null;
    const B = document.getElementById('sahrae-yt2') as HTMLIFrameElement | null;
    const C = document.getElementById('sahrae-yt3') as HTMLIFrameElement | null;
    if (!A || !B || !C) return;
    // `f` is the player that plays; `sb` the standby. They swap (preloaded song chosen).
    let f: HTMLIFrameElement = A, sb: HTMLIFrameElement = B;
    let standby: { id: string | null; ready: boolean; loaded: boolean } = { id: null, ready: false, loaded: false };
    // The third player (owner, 2026-12-29: song to video in a second): `sb` keeps the next song, so
    // Next stays instant, and `alt` this song's other version. `turn` changes the two about; all
    // that is written for the standby then serves either.
    let alt: HTMLIFrameElement = C, altState: typeof standby = { id: null, ready: false, loaded: false };
    const turn = () => { const e = sb, s = standby; sb = alt; standby = altState; alt = e; altState = s; };
    const bring = (id: string, loading = false) => { if (!hand && standby.id !== id && altState.id === id && (altState.loaded || loading)) turn(); };
    framesRef.current = { active: () => f, standby: () => sb };
    const postTo = (fr: HTMLIFrameElement, msg: unknown) => { try { fr.contentWindow?.postMessage(JSON.stringify(msg), '*'); } catch { /* ignore */ } };
    const post = (msg: unknown) => postTo(f, msg);
    const cmd = (func: string, args: unknown[] = []) => post({ event: 'command', func, args });
    const cmdTo = (fr: HTMLIFrameElement, func: string, args: unknown[] = []) => postTo(fr, { event: 'command', func, args });
    const embed = (id: string, extra = '') => `https://www.youtube.com/embed/${id}?enablejsapi=1&autoplay=1&playsinline=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0${extra}`;

    // ── The handover (song ↔ video, or the same song into a fresh player) ──
    let hand: { id: string; done: (how: Handed) => void; timer: number; nudge: number; aligned: boolean; at: number; from: number; fromT: number; picture: boolean } | null = null;
    /** Where the sound being heard is now. The clock is reported about four times a second. */
    /** Is the listener hearing it (not paused), on whichever engine? */
    const heardNow = () => (usingLocalRef.current ? !!audioElRef.current && !audioElRef.current.paused : wantPlayRef.current);
    const heardAt = () => (usingLocalRef.current ? audioElRef.current?.currentTime || 0 : liveRef.current.position);
    const dropHand = () => { if (!hand) return; window.clearTimeout(hand.timer); window.clearInterval(hand.nudge); hand = null; };
    const emptyStandby = (fr: HTMLIFrameElement) => { fr.removeAttribute('src'); try { fr.contentWindow?.location.replace('about:blank'); } catch { /* another origin */ } fr.src = 'about:blank'; standby = { id: null, ready: false, loaded: false }; };
    // The other version of the song playing waits near the moment being heard, so it has that part ready.
    followRef.current = () => {
      if (!hand && standbyAtRef.current && altState.id === standbyAtRef.current) { turn(); followNow(); turn(); } else followNow();
    };
    const followNow = () => {
      if (hand || !standby.id || !standby.ready || standbyAtRef.current !== standby.id || !heardNow()) return;
      cmdTo(sb, 'mute'); cmdTo(sb, 'seekTo', [heardAt() + 4, true]); cmdTo(sb, 'pauseVideo');
    };
    freeStandbyRef.current = () => { if (!hand && standby.loaded) emptyStandby(sb); };
    // Now Playing closed: the third player's memory is given back, the next song stays ready.
    freeOtherRef.current = () => {
      if (hand) return;
      if (standby.id && standby.id === standbyAtRef.current && altState.id) turn();
      if (altState.id || altState.loaded) { turn(); emptyStandby(sb); turn(); }
    };
    dropHandoverRef.current = () => { if (!hand) return; const id = hand.id; dropHand(); cmdTo(sb, 'mute'); cmdTo(sb, 'pauseVideo'); if (standby.id === id) standby.ready = true; };
    handoverRef.current = (id, done, picture = false) => {
      dropHand();
      bring(id, true);
      const at = Math.max(0, heardAt());
      const mine = { id, done, aligned: false, at: Date.now(), timer: 0, nudge: 0, from: 0, fromT: 0, picture };
      hand = mine;
      // Loaded at the size it will be seen (unseen as yet): grown from one pixel only once it
      // took over, YouTube fetched a sharper picture and the sound stopped for 2 s.
      if (picture) {
        const w = Math.min(window.innerWidth * 0.94, (window.innerHeight * 0.7 * 16) / 9);
        sb.style.width = `${Math.round(w)}px`; sb.style.height = `${Math.round((w * 9) / 16)}px`;
      }
      const here = standby.id === id && standby.loaded;
      // Still on its way: waited for, not started over.
      const coming = standby.id === id && !standby.loaded && (sb.getAttribute('src') || '').includes(`/${id}?`);
      cmdTo(sb, 'mute');
      if (here) { cmdTo(sb, 'seekTo', [at + 0.8, true]); cmdTo(sb, 'playVideo'); }
      else if (!coming) {
        standby = { id, ready: false, loaded: standby.loaded };
        if (standby.loaded) cmdTo(sb, 'loadVideoById', [{ videoId: id, startSeconds: at + 0.8 }]);
        else sb.src = embed(id, `&mute=1&start=${Math.floor(at + 1)}`);
      }
      // A player given a video while paused can sit there: asked again until it plays.
      mine.nudge = window.setInterval(() => { if (hand === mine) cmdTo(sb, 'playVideo'); }, 900);
      mine.timer = window.setTimeout(() => { if (hand !== mine) return; dropHandoverRef.current(); done('late'); }, 20_000);
    };
    /** The standby is playing the wanted version: level it with what is heard, then change places. */
    const handStep = (time: number | undefined) => {
      const h = hand;
      if (!h) return;
      const want = heardAt();
      const apart = typeof time === 'number' ? Math.abs(time - want) : 0;
      if (!h.aligned) {
        h.aligned = true;
        // Well apart: one correction, then wait for it to play again there. A song and its video
        // are cut a little differently anyway, and each correction cost seconds (owner, 2026-12-29).
        if (apart > 1.6 && heardNow()) { h.at = Date.now(); h.from = 0; cmdTo(sb, 'seekTo', [want + 0.35, true]); return; }
      } else if (apart > 1.2 && Date.now() - h.at < 2500) return;
      // It must really be moving, on two reports in a row, before it is trusted with the sound.
      const now = Date.now();
      if (now - h.at < 250 && h.aligned && h.at !== h.from) { if (heardNow()) return; }
      if (!h.from || typeof time !== 'number' || time < h.fromT) { h.from = now; h.fromT = time || 0; if (heardNow()) return; }
      if (heardNow() && (now - h.from < 150 || time! - h.fromT < 0.1)) return;
      const was = ytIdRef.current, on = heardNow();
      dropHand();
      const old = f; f = sb; sb = old;
      ytIdRef.current = h.id; reportedIdRef.current = h.id;
      ytStateRef.current = 1; ytStateAtRef.current = Date.now();
      frameReadyRef.current = true; hushed = false; undoneRef.current = 0; ccOffRef.current = null; captionsOffRef.current = null;
      window.clearTimeout(switchTimerRef.current);
      const local = usingLocalRef.current;
      if (local) {
        usingLocalRef.current = false; setEqReachable(false);
        for (const el of [eqElRef.current, plainElRef.current]) { try { if (el) { el.pause(); el.removeAttribute('src'); } } catch { /* ignore */ } }
      }
      wantPlayRef.current = on;
      cmd('unMute'); cmd('setVolume', [100]);
      if (!on) cmd('pauseVideo');
      cmdTo(old, 'mute'); cmdTo(old, 'pauseVideo');
      // The one left behind waits where it is, so going back is at once. A weak device keeps
      // only one player: the other's memory is given back.
      // (Not while Now Playing is open, where the switch is: loading YouTube's player again
      // took 5 s each way, owner 2026-12-29.)
      if (weakDevice() && !twoPlayersRef.current) emptyStandby(old);
      else standby = { id: local ? null : was || null, ready: true, loaded: standby.loaded && !!old.getAttribute('src') };
      setFrameSwap((n) => n + 1);
      h.done('ok');
    };

    // The standby: load a song muted; when it plays, pause it at its start (buffered).
    preloadRef.current = (id: string) => {
      if (!id || id.startsWith('dz:') || id === ytIdRef.current || standby.id === id || altState.id === id || hand) return;
      // The standby has this song's other version since the last change-over: that one is kept.
      if (roomy() && standby.id && standby.id === standbyAtRef.current) turn();
      standby = { id, ready: false, loaded: standby.loaded };
      // A player that was paused does not start a song it is given: told to play (muted) as well.
      if (standby.loaded) { cmdTo(sb, 'mute'); cmdTo(sb, 'loadVideoById', [{ videoId: id, startSeconds: 0 }]); const fr = sb, st = standby; window.setTimeout(() => { if (st.id === id && !st.ready && (st === standby || st === altState)) cmdTo(fr, 'playVideo'); }, 300); }
      else sb.src = `https://www.youtube.com/embed/${id}?enablejsapi=1&autoplay=1&mute=1&playsinline=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0`;
    };
    preloadOtherRef.current = (id: string) => {
      standbyAtRef.current = id;
      if (hand || standby.id === id || altState.id === id) return;
      if (!roomy()) { preloadRef.current(id); return; }
      turn();
      if (standby.id === id) { turn(); return; }
      standbyAtRef.current = null; preloadRef.current(id); standbyAtRef.current = id;
      turn();
    };
    let handPlaying: unknown = null, handSeen = '';
    const fromStandby = (raw: string) => {
      let d: { event?: string; info?: { currentTime?: number; playerState?: number; videoData?: { video_id?: string; author?: string; errorCode?: string | null } } };
      try { d = JSON.parse(raw); } catch { return; }
      // The next song will not play outside YouTube: found out now, so another upload of it is ready in time.
      if (standby.id && saysRefused(d, standby.id)) {
        const id = standby.id; standby.id = null;
        if (hand && hand.id === id) { const done = hand.done; dropHand(); noteRefused(id); done('refused'); return; }
        refusedAheadRef.current(id); return;
      }
      const info = d?.info as unknown;
      // onStateChange sends the state alone; infoDelivery an object.
      const s = typeof info === 'number' ? info : d?.info?.playerState, vid = d?.info?.videoData?.video_id;
      if (hand && standby.id === hand.id) {
        if (vid && vid !== hand.id) return; // still speaking of what it held before
        if (vid) handSeen = vid;
        // Shorter than where the song has got to: nothing to change over to.
        if (s === 0 && handSeen === hand.id) { const done = hand.done; dropHand(); standby.id = null; done('late'); return; }
        const t = typeof info === 'object' && info ? d?.info?.currentTime : undefined;
        // Playing, and its clock running: only then is there sound to hand over to.
        if (s === 1) handPlaying = hand; else if (s !== undefined) { handPlaying = null; hand.from = 0; }
        const by = d?.info?.videoData?.author;
        if (hand.picture && handSeen === hand.id && by && /-\s*topic\s*$/i.test(by)) {
          const done = hand.done; dropHand(); standby.ready = true; cmdTo(sb, 'pauseVideo'); stillsRef.current.add(standby.id); done('still'); return;
        }
        if (handPlaying === hand && handSeen === hand.id && typeof t === 'number' && t > 0) handStep(t);
        return;
      }
      // Loaded but not started: play it, muted, so it buffers.
      if ((s === -1 || s === 5) && standby.id && (!vid || vid === standby.id) && !standby.ready) { cmdTo(sb, 'mute'); cmdTo(sb, 'playVideo'); }
      if (s === 1 && standby.id && (!vid || vid === standby.id) && !standby.ready) {
        standby.ready = true;
        cmdTo(sb, 'pauseVideo'); cmdTo(sb, 'seekTo', [standbyAtRef.current === standby.id ? Math.max(0, heardAt()) : 0, true]);
      }
    };

    // The song that is leaving goes quiet at once, while the next is matched or fetched
    // (owner, 2026-12-05: "keeps playing the previous song"). Muted, not paused, so the
    // player's state, the notification and Android's effects are not disturbed.
    // Heard again only once the NEW song reports playing: unmuted straight away, an old song
    // still running (a switch this device refused) would be heard again too.
    let hushed = false;
    hushRef.current = () => { hushed = true; cmd('mute'); };
    // Under the DJ's voice the song drops back, as a radio presenter talks over an intro.
    duckRef.current = (on: boolean) => {
      cmd('setVolume', [on ? 30 : 100]);
      for (const el of [eqElRef.current, plainElRef.current]) { try { if (el) el.volume = on ? 0.3 : 1; } catch { /* ignore */ } }
    };
    levelRef.current = (v: number) => {
      const l = Math.max(0, Math.min(1, v));
      cmd('setVolume', [Math.round(l * 100)]);
      for (const el of [eqElRef.current, plainElRef.current]) { try { if (el) el.volume = l; } catch { /* ignore */ } }
    };
    playerRef.current = {
      loadVideoById: (id: string, start?: number) => {
        wantPlayRef.current = true;
        if (hand) { const done = hand.done; dropHand(); standby.id = null; window.setTimeout(() => done('dropped'), 0); }
        stallRef.current = { pos: -1, at: Date.now(), tries: stallRef.current.id === id ? stallRef.current.tries : 0, id };
        if (id !== ytIdRef.current) undoneRef.current = 0;
        ytIdRef.current = id;
        ytStateRef.current = -1; ytStateAtRef.current = Date.now();
        if (isAway()) bgLog(`Loading "${titleRef.current}"`);
        window.clearTimeout(switchTimerRef.current);
        // The standby has this song: swap the players and play what is buffered.
        bring(id);
        if (standby.id === id && standby.loaded) {
          const old = f; f = sb; sb = old;
          standby = { id: null, ready: false, loaded: true };
          cmdTo(old, 'pauseVideo'); cmdTo(old, 'mute');
          frameReadyRef.current = true; reportedIdRef.current = id;
          cmd('seekTo', [start && start > 1 ? Math.floor(start) : 0, true]);
          cmd('unMute'); cmd('setVolume', [100]); cmd('playVideo');
          setFrameSwap((n) => n + 1);
          // Not playing soon after all (the standby had dropped it): load it in place.
          switchTimerRef.current = window.setTimeout(() => {
            if (ytIdRef.current === id && ytStateRef.current !== 1 && ytStateRef.current !== 3) cmd('loadVideoById', [{ videoId: id, startSeconds: start && start > 1 ? Math.floor(start) : 0 }]);
          }, 1500);
          return;
        }
        const reload = () => {
          frameReadyRef.current = false; reportedIdRef.current = null;
          f.src = `https://www.youtube.com/embed/${id}?enablejsapi=1&autoplay=1&playsinline=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0`
            + (start && start > 1 ? `&start=${Math.floor(start)}` : '');
        };
        // Into the player already loaded, when it is there and this device allows it.
        if (frameReadyRef.current && inPlaceRef.current) {
          cmd('loadVideoById', [{ videoId: id, startSeconds: start && start > 1 ? Math.floor(start) : 0 }]);
          switchTimerRef.current = window.setTimeout(() => {
            if (ytIdRef.current !== id || reportedIdRef.current === id) return;
            inPlaceRef.current = false;
            try { sessionStorage.setItem('sahrae.yt.inplace', '0'); } catch { /* this load only */ }
            reload();
          }, 2500);
          return;
        }
        reload();
      },
      playVideo: () => { wantPlayRef.current = true; cmd('playVideo'); },
      pauseVideo: () => { wantPlayRef.current = false; cmd('pauseVideo'); },
      stopVideo: () => { wantPlayRef.current = false; cmd('stopVideo'); },
      seekTo: (s: number) => cmd('seekTo', [s, true]),
      setPlaybackRate: (r: number) => cmd('setPlaybackRate', [r]),
      getCurrentTime: () => liveRef.current.position,
      getDuration: () => liveRef.current.duration,
    };
    readyRef.current = true;

    // The embed starts posting state once it receives a 'listening' message.
    const onFrameLoad = (e: Event) => {
      const fr = e.currentTarget as HTMLIFrameElement;
      postTo(fr, { event: 'listening', id: 1, channel: 'widget' });
      if (fr === alt) { altState.loaded = !!fr.getAttribute('src') && fr.getAttribute('src') !== 'about:blank'; if (altState.loaded) cmdTo(fr, 'mute'); return; }
      if (fr === sb) { standby.loaded = !!fr.getAttribute('src') && fr.getAttribute('src') !== 'about:blank'; if (standby.loaded) { cmdTo(fr, 'mute'); if (hand) cmdTo(fr, 'playVideo'); } return; }
      frameReadyRef.current = !!f.getAttribute('src');
      if (isAway()) bgLog('Song page loaded');
    };
    // An empty player, loaded before the first song (it then switches in, not reloads).
    warmPlayerRef.current = () => {
      if (f.getAttribute('src') || ytIdRef.current) return;
      f.src = 'https://www.youtube.com/embed/?enablejsapi=1&autoplay=0&playsinline=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0';
    };
    A.addEventListener('load', onFrameLoad);
    B.addEventListener('load', onFrameLoad);
    C.addEventListener('load', onFrameLoad);
    // Warmed as Sahrae opens, not at the first Play (owner, 2026-12-14: the first song after
    // opening the app took long; YouTube's player had to download first). A few seconds in,
    // once the opening is done, on Data Saver too (owner, 2026-12-14); not while Sahrae is in the background.
    const warmSoon = window.setTimeout(() => { if (!isAway()) warmPlayerRef.current(); }, 4000);

    const onMsg = (e: MessageEvent) => {
      if (typeof e.data !== 'string' || e.origin.indexOf('youtube') < 0) return;
      if (e.source === sb.contentWindow) { fromStandby(e.data); return; }
      if (e.source === alt.contentWindow) { turn(); fromStandby(e.data); turn(); return; }
      if (e.source && e.source !== f.contentWindow) return;
      let d: { event?: string; info?: { currentTime?: number; duration?: number; playerState?: number } };
      try { d = JSON.parse(e.data); } catch { return; }
      if (!d || !d.event) return;
      // The next song is still being looked up: what the player says is about the last one.
      // Heeded, it showed the new song as playing, and the old one ending skipped the new one.
      if (loadedIdRef.current?.startsWith('dz:')) return;
      if (usingLocalRef.current && d.event === 'onError') return;
      // The uploader does not let this one play outside YouTube. Given to a player already
      // loaded, it sends no error: it only notes "auth" and sits silent for good (owner,
      // 2026-12-15: "took 5 mins"). Another upload of the same song is found and played.
      const id = ytIdRef.current;
      if (id && loadedIdRef.current === id && !usingLocalRef.current) {
        if (isRefused(id)) return; // already being replaced
        if (saysRefused(d, id)) {
          noteRefused(id);
          // Refused part-way through: the other upload carries on from here, not from the start.
          resumeAtRef.current = liveRef.current.position > 5 ? liveRef.current.position : 0;
          loadedIdRef.current = null;
          setQueue((q) => [...q]);
          return;
        }
      }
      // The song's VIDEO is refused, not the song: the song goes on, and the next video is tried.
      if (id && loadedIdRef.current && loadedIdRef.current !== id && !usingLocalRef.current && saysRefused(d, id)) {
        noteRefused(id);
        videoRefusedRef.current(id);
        return;
      }
      // Its stream was cut off part-way: picked up again where it was, at once.
      if (id && loadedIdRef.current && !usingLocalRef.current && wantPlayRef.current && saysCut(d, id)) {
        const c = cutRef.current, now = Date.now(), pos = liveRef.current.position;
        if (c.id === id && now - c.at < 4000) return; // the same cut, said again
        const n = c.id === id && pos - c.pos < 25 ? c.n + 1 : 0;
        cutRef.current = { id, n, at: now, pos };
        const act = cutStep(n);
        bgLog(`YouTube cut the song off at ${mmss(pos)}: ${act}`);
        // Into the same player first (about a second); its whole page only if that is cut too.
        if (act === 'reload') { if (n > 0) frameReadyRef.current = false; setBuffering(true); playerRef.current?.loadVideoById?.(id, pos); return; }
        if (act === 'other') {
          if (loadedIdRef.current !== id) { videoRefusedRef.current(id); return; }
          resumeAtRef.current = pos; skipUploadRef.current = id;
          loadedIdRef.current = null; setQueue((q) => [...q]);
          return;
        }
      }
      if (d.event === 'onError') {
        // 101 and 150 both mean the uploader disallowed playback outside
        // YouTube. That is a property of the video, not a fault in the app, and
        // silently skipping it made the app look broken for videos the listener
        // can plainly see on YouTube.
        const code = Number((d as { info?: number }).info);
        setPlaybackError(
          code === 101 || code === 150
            ? 'The uploader does not allow this one to play outside YouTube. Skipping.'
            : code === 100
              ? 'That video is no longer available. Skipping.'
              : 'YouTube could not play that one. Skipping.',
        );
        skipRef.current();
        return;
      }
      if ((d.event === 'infoDelivery' || d.event === 'onStateChange') && d.info) {
        const info = d.info as typeof d.info & { videoData?: { video_id?: string } };
        // Which song is speaking: after a switch the old one can still report its
        // time, or that it ended (which would skip the new one).
        if (info.videoData?.video_id) reportedIdRef.current = info.videoData.video_id;
        if (reportedIdRef.current && ytIdRef.current && reportedIdRef.current !== ytIdRef.current) return;
        if (typeof info.currentTime === 'number') setPosition(info.currentTime);
        if (typeof info.duration === 'number' && info.duration > 0) { liveRef.current.duration = info.duration; setDuration(info.duration); }
        if (typeof info.playerState === 'number') {
          const s = info.playerState; // -1 unstarted · 0 ended · 1 playing · 2 paused · 3 buffering · 5 cued
          // Captions off on every song (owner, 2026-12-09), even when the viewer's
          // YouTube account asks for them: cc_load_policy alone is overridden.
          if ((s === 1 || s === 3) && ccOffRef.current !== ytIdRef.current) {
            ccOffRef.current = ytIdRef.current;
            CC_OFF.forEach(([f, a]) => cmd(f, a));
            window.setTimeout(() => CC_OFF.forEach(([f, a]) => cmd(f, a)), 1500);
          }
          if (s !== ytStateRef.current) {
            ytStateRef.current = s; ytStateAtRef.current = Date.now();
            if (isAway()) bgLog(`Song ${YT_STATE[s] ?? s} at ${mmss(liveRef.current.position)}`);
            // Paused, but not by the listener: Android or YouTube did it because
            // Sahrae is off screen. Play on (a few times per song at most).
            if (s === 2 && isAway() && wantPlayRef.current && !usingLocalRef.current) {
              if (undoneRef.current < 8) {
                undoneRef.current++;
                bgLog('Paused by the phone, not by you: playing on');
                setTimeout(() => { if (isAway() && wantPlayRef.current && !usingLocalRef.current) cmd('playVideo'); }, 400);
              } else if (undoneRef.current++ === 8) bgLog('Stopped undoing pauses on this song');
            }
          }
          if (s === -1 && wantPlayRef.current && nudgedRef.current !== ytIdRef.current) {
            const want = ytIdRef.current; nudgedRef.current = want;
            window.setTimeout(() => { if (ytIdRef.current === want && ytStateRef.current === -1 && wantPlayRef.current) cmd('playVideo'); }, 300);
          }
          if (s === 1 && hushed) { hushed = false; cmd('unMute'); cmd('setVolume', [100]); }
          // Each start: the speed for what this is (a song is always 1x; services/listenRate.ts).
          // YouTube puts a newly loaded video back to 1x, so it is set when it starts.
          if (s === 1 && rateSetRef.current !== ytIdRef.current) { rateSetRef.current = ytIdRef.current; cmd('setPlaybackRate', [wantRateRef.current]); }
          // A music video plays clean: YouTube can switch captions on by itself (the viewer's own
          // setting, or automatic lyrics); taken off each time a song starts (owner, 2026-12-08).
          if (s === 1 && captionsOffRef.current !== ytIdRef.current) {
            captionsOffRef.current = ytIdRef.current;
            cmd('unloadModule', ['captions']); cmd('unloadModule', ['cc']);
          }
          if (s === 1) { setIsPlaying(true); setBuffering(false); setPlaybackError(null); restoredRef.current = null; setActive(true); window.dispatchEvent(new CustomEvent('sahrae:audioclaim', { detail: 'music' })); }
          else if (s === 2) { setIsPlaying(false); }
          else if (s === 3) { setBuffering(true); }
          else if (s === 0) { endedRef.current(); }
        }
      }
    };
    window.addEventListener('message', onMsg);

    if (pendingRef.current) { playerRef.current.loadVideoById(pendingRef.current, takeStartAt(pendingRef.current) || undefined); pendingRef.current = null; }

    return () => { window.clearTimeout(warmSoon); window.removeEventListener('message', onMsg); A.removeEventListener('load', onFrameLoad); B.removeEventListener('load', onFrameLoad); C.removeEventListener('load', onFrameLoad); };
  }, []);

  // A song that sits unstarted, loading or paused while Sahrae is away (and the
  // listener wants it playing): nudge it after 8 s, reload it where it was after
  // 30 s, twice at most per song. A song reported as playing is left alone.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let reloads = 0, reloadsFor = '', nudged = 0;
    const onAway = () => bgLog(`${isAway() ? 'Left' : 'Back'}: "${titleRef.current || 'nothing'}" ${
      usingLocalRef.current ? 'direct audio' : (YT_STATE[ytStateRef.current] ?? ytStateRef.current)} at ${mmss(liveRef.current.position)}`);
    window.addEventListener('sahrae:away', onAway);
    const iv = setInterval(() => {
      const s = ytStateRef.current;
      if (!isAway() || !wantPlayRef.current || usingLocalRef.current || !ytIdRef.current || s === 1 || s === 0) return;
      if (reloadsFor !== ytIdRef.current) { reloadsFor = ytIdRef.current; reloads = 0; }
      const stuck = (Date.now() - ytStateAtRef.current) / 1000;
      if (stuck >= 30 && reloads < 2) {
        reloads++;
        bgLog(`Song stuck (${YT_STATE[s] ?? s}) at ${mmss(liveRef.current.position)}: reloading it`);
        playerRef.current?.loadVideoById?.(ytIdRef.current, liveRef.current.position);
      } else if (stuck >= 8 && nudged !== ytStateAtRef.current) {
        nudged = ytStateAtRef.current;
        bgLog(`Song ${YT_STATE[s] ?? s} for ${Math.round(stuck)} s: asking it to play`);
        playerRef.current?.playVideo?.();
      }
    }, 4000);
    return () => { clearInterval(iv); window.removeEventListener('sahrae:away', onAway); };
  }, []);

  // The same on screen, website and apps: YouTube's player can load and then just sit there,
  // and nothing noticed. Told to play again, then its page reloaded, then the listener is told.
  useEffect(() => {
    let song = '', reloads = 0, nudgedAt = 0;
    const iv = setInterval(() => {
      const id = ytIdRef.current;
      const heard = loadedIdRef.current;
      if (!wantPlayRef.current || usingLocalRef.current || !id || !heard || heard.startsWith('dz:') || restoredRef.current === heard) return;
      // The song is nearly over and the standby may hold its other version: the next one goes in.
      const left = liveRef.current.duration - liveRef.current.position;
      if (left > 3 && left < 25 && lateRef.current !== heard) { lateRef.current = heard; lateNextRef.current(); }
      // A song that was playing and stopped moving, on screen or not.
      const st = stallRef.current, now = Date.now(), pos = liveRef.current.position, state = ytStateRef.current;
      if (st.id !== id) stallRef.current = { pos, at: now, tries: 0, id };
      else if (Math.abs(pos - st.pos) > 0.2) { st.moved = (st.moved || 0) + 1; st.pos = pos; st.at = now; if (st.moved > 8) { st.tries = 0; st.moved = 0; } }
      else if (pos > 1 && (state === 3 || state === 1) && !fadedRef.current) {
        const act = stallStep({ stalledMs: now - st.at, tries: st.tries, online: navigator.onLine !== false });
        if (act !== 'wait') {
          st.tries++; st.moved = 0;
          if (isAway()) bgLog(`Song stopped at ${mmss(pos)}: ${act}`);
          if (act === 'seek') { cmdStall(pos); return; }
          if (act === 'reload') { frameReadyRef.current = false; playerRef.current?.loadVideoById?.(id, pos); return; }
          if (act === 'other') {
            // A video that will not go on gives way to the song itself; a song to another upload of it.
            if (id !== heard) { videoRefusedRef.current(id); return; }
            resumeAtRef.current = pos; skipUploadRef.current = id;
            loadedIdRef.current = null; setQueue((q) => [...q]);
            return;
          }
          wantPlayRef.current = false; restoredRef.current = heard; startAtRef.current = { id: heard, at: pos };
          setBuffering(false); setIsPlaying(false);
          setPlaybackError('The connection dropped. Press Play to carry on from here.');
          return;
        }
      }
      if (isAway()) return;
      if (song !== id) { song = id; reloads = 0; }
      const at = ytStateAtRef.current;
      const step = stuckStep({ state: ytStateRef.current, stuckMs: Date.now() - at, nudged: nudgedAt === at, reloads });
      if (step === 'nudge') { nudgedAt = at; playerRef.current?.playVideo?.(); }
      else if (step === 'reload') {
        reloads++;
        frameReadyRef.current = false; // its whole page, not another song into a stuck player
        playerRef.current?.loadVideoById?.(id, liveRef.current.position);
      } else if (step === 'giveup') {
        wantPlayRef.current = false; restoredRef.current = heard;
        setBuffering(false); setIsPlaying(false);
        setPlaybackError('This song did not start. Press Play to try again.');
      }
    }, 1000);
    return () => clearInterval(iv);
  }, []);

  // ── the offline <audio> element (downloaded tracks play here) ──
  //
  // TWO ELEMENTS, because the equaliser cannot be taken off one.
  // The EQ element is crossOrigin='anonymous' and wired into Web Audio, which is
  // only audible for media served with CORS. About a third of the top podcasts
  // are not (measured 2026-10-27: Anchor/Spotify, hearthis.at, Simplecast — 17
  // of 59 shows across US/KE/GB). The old fallback dropped the attribute and
  // replayed on the SAME element, which is still routed through Web Audio, so it
  // played silence: the bar moved and nothing came out. Those sources now play
  // on a plain element that never touches Web Audio; the EQ is honestly off for
  // them (eqReachable false) and their host is remembered for next time.
  useEffect(() => {
    const make = (withEq: boolean) => {
      const a = new Audio();
      a.preload = 'auto';
      // Required before any src is set on the EQ element: without it a
      // non-CORS source would play silently instead of raising an error.
      if (withEq) a.crossOrigin = 'anonymous';
      const mine = () => audioElRef.current === a;
      const onPlay = () => { if (!mine()) return; if (withEq) resumeEq(); setIsPlaying(true); setBuffering(false); setActive(true); window.dispatchEvent(new CustomEvent('sahrae:audioclaim', { detail: 'music' })); };
      const onPause = () => { if (mine()) setIsPlaying(false); };
      const onWaiting = () => { if (mine()) setBuffering(true); };
      const onEnded = () => {
        if (!mine()) return;
        // The file ran out well before the song does: the rest is played from YouTube.
        const c = liveCurrentRef.current, at = a.currentTime || 0;
        if (usingLocalRef.current && c && !c.audioUrl && !c.isPodcast && !downloads.has(c.id) && c.duration > 40 && at < c.duration - 12) {
          usingLocalRef.current = false; setEqReachable(false);
          playerRef.current?.loadVideoById?.(c.id, at);
          return;
        }
        endedRef.current();
      };
      const onError = () => {
        if (!mine() || !a.getAttribute('src')) return;
        // Some publishers sign their tracking chain and refuse the direct file, so
        // one retry with the original URL before giving up. Only once — a second
        // failure is a real failure, and retrying forever would spin silently.
        const alt = altSrcRef.current;
        if (alt) {
          altSrcRef.current = null;
          try { a.src = alt; a.play().catch(() => {}); return; } catch { /* fall through */ }
        }
        // The source may simply not allow CORS, which the crossOrigin attribute
        // turns into this very error. Playback matters more than the equaliser:
        // hand the same URL to the plain element.
        if (withEq && plainElRef.current) {
          const src = a.src;
          noCorsHosts.add(hostOf(src));
          playPlain(src, a.playbackRate);
          return;
        }
        // MediaError codes: 2 network, 3 decode, 4 unsupported/404. A podcast MP3
        // that 404s or redirects to HTML lands on 4, which is by far the common
        // case and used to leave the player sitting at 0:00 pretending to play.
        const code = a.error?.code;
        setIsPlaying(false);
        setBuffering(false);
        setPlaybackError(
          code === 2 ? 'Lost the connection while loading this episode.'
            : code === 3 ? 'This episode is in a format the browser cannot play.'
              : 'This episode could not be loaded. The file may have moved or been removed.',
        );
      };
      const onTime = () => { if (mine() && usingLocalRef.current) { setPosition(a.currentTime || 0); if (a.duration && isFinite(a.duration)) setDuration(a.duration); } };
      a.addEventListener('play', onPlay); a.addEventListener('playing', onPlay);
      a.addEventListener('pause', onPause); a.addEventListener('waiting', onWaiting);
      a.addEventListener('ended', onEnded); a.addEventListener('timeupdate', onTime);
      a.addEventListener('error', onError);
      a.addEventListener('stalled', onWaiting);
      return a;
    };
    const eqEl = make(true);
    const plainEl = make(false);
    eqElRef.current = eqEl;
    plainElRef.current = plainEl;
    audioElRef.current = eqEl;
    // Build the EQ graph once, around the EQ element only.
    attachEq(eqEl);
    applyWebEq(loadEq());
    return () => { for (const a of [eqEl, plainEl]) { try { a.pause(); a.removeAttribute('src'); } catch { /* ignore */ } } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Move playback onto the unprocessed element (a source that refuses CORS).
  const playPlain = (src: string, rate = 1) => {
    const eqEl = eqElRef.current, plainEl = plainElRef.current;
    if (!plainEl) return;
    audioElRef.current = plainEl;
    try { if (eqEl) { eqEl.pause(); eqEl.removeAttribute('src'); } } catch { /* ignore */ }
    setEqReachable(false);
    plainEl.muted = false;
    plainEl.src = src;
    plainEl.playbackRate = rate;
    plainEl.play().catch((err: unknown) => {
      if ((err as { name?: string })?.name === 'NotAllowedError') return;
      setPlaybackError('Could not start this episode. Tap play to try again.');
    });
  };

  /** Silence what is playing now, for the moment between songs. */
  const hush = () => {
    try { hushRef.current(); } catch { /* no player yet */ }
    for (const el of [eqElRef.current, plainElRef.current]) { try { if (el) el.muted = true; } catch { /* ignore */ } }
  };

  // Route a resolved source to the right lane: the <audio> element for a real
  // file, otherwise the YouTube iframe. Split out of the effect below so the
  // effect can await the source without nesting all of this inside a callback.
  const applyLocal = (local: string | null, c: Track, startAt = 0) => {
    engineRef.current = c.id;
    // A new source starts on the EQ element unless its host is known to refuse
    // CORS, in which case it goes straight to the plain one (no failed first load).
    const plain = !!local && noCorsHosts.has(hostOf(local));
    const a = (plain ? plainElRef.current : eqElRef.current) || audioElRef.current;
    if (local && a) {
      const other = a === eqElRef.current ? plainElRef.current : eqElRef.current;
      try { if (other) { other.pause(); other.removeAttribute('src'); } } catch { /* ignore */ }
      audioElRef.current = a;
      usingLocalRef.current = true; setEqReachable(!plain);
      try { playerRef.current?.pauseVideo?.(); } catch { /* ignore */ }
      a.muted = false;
      a.defaultPlaybackRate = wantRateRef.current;
      a.src = local;
      a.playbackRate = wantRateRef.current;
      if (startAt > 1) { try { a.currentTime = startAt; } catch { /* set once it loads */ } a.addEventListener('loadedmetadata', () => { try { if (a.currentTime < startAt - 2) a.currentTime = startAt; } catch { /* ignore */ } }, { once: true }); }
      // Only meaningful when the source we just set is the unwrapped one.
      altSrcRef.current = (local === c.audioUrl && c.audioUrlAlt) ? c.audioUrlAlt : null;
      setPlaybackError(null);
      a.play().catch((err: unknown) => {
        // NotAllowedError is the browser's autoplay policy, not a broken file —
        // the listener just has to press play once. Anything else is a failure.
        const name = (err as { name?: string })?.name;
        if (name === 'NotAllowedError') return;
        setPlaybackError('Could not start this episode. Tap play to try again.');
      });
      setActive(true);
    } else {
      usingLocalRef.current = false; setEqReachable(false);
      for (const el of [eqElRef.current, plainElRef.current]) {
        try { if (el) { el.pause(); el.removeAttribute('src'); el.load(); } } catch { /* ignore */ }
      }
      if (readyRef.current && playerRef.current) {
        // In Video mode a song whose video is already known starts as the video.
        const mv = videoModeRef.current && !c.isPodcast ? knownVideo(c.id, notWatchable) : '';
        playerRef.current.loadVideoById(mv || c.id, takeStartAt(c.id) || undefined);
        // Nudge play in case autoplay doesn't kick in on the WebView.
        const nid = c.id;
        setTimeout(() => { try { if (loadedIdRef.current === nid && !usingLocalRef.current) playerRef.current?.playVideo?.(); } catch { /* ignore */ } }, 1200);
      } else {
        pendingRef.current = c.id;
      }
    }
  };

  /**
   * The song playing in YouTube's player goes over to Sahrae's own copy of it, heard all
   * the way: the copy is brought to the same moment and playing, muted, before YouTube's
   * is stopped. It used to be stopped first, a silence in the middle of a song.
   */
  const moveToFile = (src: string, c: Track) => {
    const a = eqElRef.current;
    if (!a) return;
    audioElRef.current = plainElRef.current; // until it takes over, what this one reports is not the song's state
    const at = () => liveRef.current.position;
    let over = false;
    const drop = () => { a.removeEventListener('playing', on); window.clearTimeout(t); };
    const on = () => {
      if (over) return;
      if (loadedIdRef.current !== c.id || usingLocalRef.current || videoModeRef.current) { over = true; drop(); if (!usingLocalRef.current) { a.pause(); a.removeAttribute('src'); } return; }
      if (Math.abs(a.currentTime - at()) > 0.5) { try { a.currentTime = at() + 0.12; } catch { /* as it is */ } }
      over = true; drop();
      audioElRef.current = a; usingLocalRef.current = true; setEqReachable(true);
      a.muted = false;
      try { playerRef.current?.pauseVideo?.(); } catch { /* no player */ }
      if (a.duration && isFinite(a.duration)) setDuration(a.duration);
      setIsPlaying(true); setBuffering(false);
    };
    // Not possible this time: YouTube's player simply carries on.
    const t = window.setTimeout(() => { if (!over) { over = true; drop(); if (!usingLocalRef.current) { a.pause(); a.removeAttribute('src'); } } }, 8000);
    a.addEventListener('playing', on);
    a.muted = true; a.src = src; a.defaultPlaybackRate = wantRateRef.current; a.playbackRate = wantRateRef.current;
    a.addEventListener('loadedmetadata', () => { try { a.currentTime = at() + 0.15; } catch { /* ignore */ } }, { once: true });
    a.play().catch(() => {});
  };

  // ── load the active track whenever it actually changes (guarded so that
  //    appending radio tracks to the queue never restarts the current song) ──
  useEffect(() => {
    const c = queue[index];
    if (!c || loadedIdRef.current === c.id) return;
    // Whatever was playing stops being heard now, not when the next song is ready.
    hush();
    // A catalogue song (Deezer) is matched to its YouTube audio as it comes up,
    // then put in its place; the next few are matched quietly ahead of time.
    // So is a song whose upload YouTube refuses to play here: another one takes its place.
    const skip = skipUploadRef.current === c.id ? c.id : null;
    if (skip) skipUploadRef.current = null;
    if (c.id.startsWith('dz:') || (!c.audioUrl && !c.isPodcast && (skip || isRefused(c.id)) && !downloads.has(c.id))) {
      loadedIdRef.current = c.id;
      const resumeAt = resumeAtRef.current; resumeAtRef.current = 0;
      setBuffering(true);
      // The song before's clock is no use to anyone. Left running while this one is
      // matched, it read as "nearly over" and the crossfade skipped this song too.
      setPosition(0); setDuration(0);
      const at = index;
      setPlaybackError(null);
      void resolveForPlay(c, skip).then(({ id: yt, answered }) => {
        if (loadedIdRef.current !== c.id) return; // moved on meanwhile
        if (yt && resumeAt > 1) startAtRef.current = { id: yt, at: resumeAt };
        // Only this upload was in trouble, and there is no other: this one again, from there.
        if (!yt && skip) { playerRef.current?.loadVideoById?.(c.id, resumeAt); return; }
        if (!yt && !answered) {
          // No server could say. The song stays, Play tries again: dropping it went through
          // a whole mix in silence, one wait after another (owner, 2026-12-15: "took 5 mins").
          restoredRef.current = c.id;
          wantPlayRef.current = false;
          try { playerRef.current?.pauseVideo?.(); } catch { /* no player yet */ }
          setBuffering(false); setIsPlaying(false);
          setPlaybackError('Could not reach the music service. Press Play to try again.');
          return;
        }
        if (yt) {
          loadedIdRef.current = null;
          setQueue((prev) => prev.map((t, k) => (k === at && t.id === c.id ? { ...t, id: yt } : t)));
        } else {
          // No real recording of it on YouTube: on to the next song rather than something else.
          setQueue((prev) => prev.filter((t, k) => !(k === at && t.id === c.id)));
        }
      });
      void prefetchMatches(queue.slice(index + 1, index + 4).filter((t) => t.id.startsWith('dz:')));
      return;
    }
    loadedIdRef.current = c.id;
    setPosition(0); setDuration(0);
    // Real-file lane: a downloaded file, OR a direct audio URL (podcast RSS /
    // owned catalog). Both play through the <audio> element, which keeps playing
    // in the BACKGROUND (the YouTube iframe can't). YouTube tracks have no
    // audioUrl → fall through to the unchanged iframe path.
    //
    // A web download is a Blob in IndexedDB, so resolving it is async. Await it,
    // then re-check the track hasn't changed underneath — skipping quickly
    // between tracks must not start the previous one's file.
    void (async () => {
      let local = (await downloads.localSrcAsync(c.id).catch(() => null)) || c.audioUrl || null;
      if (loadedIdRef.current !== c.id) return; // superseded while we were reading
      // Equaliser on, in the Android app, listening rather than watching: the
      // song plays through Sahrae's own audio engine so the equaliser shapes it
      // (services/hifiAudio.ts). Falls back to YouTube's player if the audio
      // cannot be had in time.
      // It used to wait up to 15 s for the whole song to download, with the last song still
      // playing. Now: a moment at most; if it is not there yet, the song starts in YouTube's
      // player straight away and moves over, at the same second, once its audio arrives.
      let upgrade = false;
      // Waited for only when it is already here or on its way (fetched ahead as the next song):
      // a song just tapped has to be downloaded whole, which never finished inside the wait, so
      // every tap sat silent for 1.2 s before YouTube even started (owner, 2026-12-09: "once I
      // click play, it should immediately play").
      const hs = hifiState(c.id);
      if (!local && !c.isPodcast && hifiWanted() && !videoModeRef.current && hs !== 'none') {
        setBuffering(true);
        local = await hifiSrc(c.id, hs === 'ready' ? 50 : HIFI_WAIT_MS, c.duration);
        if (loadedIdRef.current !== c.id) return;
        upgrade = !local;
      } else if (!local && !c.isPodcast && hifiWanted() && !videoModeRef.current) upgrade = true;
      applyLocal(local, c, takeStartAt(c.id));
      for (const after of queue.slice(index + 1, index + 3)) prefetchHifi(after.id, after.duration);
      if (upgrade) {
        void hifiSrc(c.id, 60_000, c.duration).then((src) => {
          if (!src || loadedIdRef.current !== c.id || usingLocalRef.current || !hifiWanted() || videoModeRef.current) return;
          moveToFile(src, c);
        });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, queue]);

  refusedAheadRef.current = (id) => {
    noteRefused(id);
    const t = queue.find((x) => x.id === id);
    if (!t || t.isPodcast || id === queue[index]?.id) return;
    void resolveForPlay(t).then(({ id: other }) => {
      if (other) setQueue((prev) => prev.map((x, k) => (x.id === id && k !== index ? { ...x, id: other } : x)));
    });
  };

  // ── Autoplay radio: as the queue nears its end, extend it with songs related
  //    to what's playing (YouTube-Music-style "Up Next") so music NEVER stops. ──
  //    Related to the current track alone dries up (its picks are soon all in the
  //    queue), so we cascade seeds — current → recent queued tracks → an artist
  //    radio search — until we find fresh songs. This is the endless-radio that
  //    Spotify / YT Music do. ──
  useEffect(() => {
    const c = queue[index];
    if (!c || !autoplay) return;
    if (c.audioUrl) return; // podcasts / owned tracks: no YouTube radio extension
    if (index < queue.length - 2) return; // only when ≤2 tracks remain
    if (extendingRef.current === c.id) return;
    extendingRef.current = c.id;
    (async () => {
      // Nothing already queued or recently played comes back, in any version.
      const avoid = new Set([...queue, ...recentlyPlayed].map((t) => songBase(t.title)));
      const appendNew = (list: Track[]) => setQueue((prev) => {
        const queued = new Set(prev.map((t) => songBase(t.title)));
        const add = list.filter((t) => !queued.has(songBase(t.title)));
        return add.length ? [...prev, ...add] : prev;
      });
      // The DJ plays: its next run, not radio. When the library is all played, radio carries on.
      if (djActive() && extendDj(appendNew)) return;
      // The catalogue first: this artist and related artists, as Spotify's radio does (upNext.ts).
      const cat = await upNext(c, avoid, 25, stationCtx()).catch(() => []);
      if (extendingRef.current !== c.id) return;
      if (cat.length >= 8) { appendNew(cat.map((t) => ({ ...asTrack(t), via: 'radio' as const }))); return; }

      // Fallback: YouTube's related videos, held to the same rules.
      const have = new Set(queue.map((t) => t.id));
      const fresh: Track[] = [];
      const take = (list: Track[]) => {
        for (const t of list) {
          if (!t || have.has(t.id) || isVersion(t.title) || avoid.has(songBase(t.title))) continue;
          have.add(t.id); avoid.add(songBase(t.title)); fresh.push(t);
        }
      };
      // 1) related to what's playing
      take(await ytmusic.related(c.id).catch(() => [] as Track[]));
      // 2) thin? seed off the freshest queued tracks (different roots = new picks)
      if (fresh.length < 8) {
        for (const s of [...queue].slice(-3).reverse()) {
          if (fresh.length >= 12) break;
          take(await ytmusic.related(s.id).catch(() => [] as Track[]));
        }
      }
      // 3) last resort so it can never dead-end: the current artist's radio
      if (fresh.length < 5 && c.artist) {
        take(await ytmusic.search(`${c.artist} mix`).catch(() => [] as Track[]));
      }
      if (!fresh.length) return;
      // Diversify the appended run so radio doesn't stack the same artist.
      appendNew(diverseSample(fresh, 25));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, queue.length, autoplay]);

  const lastCrossfadeRef = useRef<string | null>(null);

  // Reset crossfade trigger on track change
  useEffect(() => {
    lastCrossfadeRef.current = null;
  }, [current?.id]);

  // ── poll position / duration from the player (offline audio drives its own
  //    position via timeupdate, so skip the IFrame poll when playing local) ──
  // Crossfade (QA, 2026-12-10): it used to skip to the next song N seconds early with no
  // fade, ignored Repeat One, and called a next() from the render that started the
  // poll, so later songs were not cut at all. Now the song is faded out over its last N
  // seconds and handed on through the same path as a song that ended (skipRef: always
  // the current queue). Repeat One plays its song to the end and again, unfaded.
  const fadeFor = (pos: number, d: number) => {
    if (crossfade <= 0 || repeatRef.current === 'one' || !d || d < crossfade * 3) return;
    const left = d - pos;
    if (left <= crossfade) { fadedRef.current = true; levelRef.current(left / crossfade); }
    if (left <= 0.6 && lastCrossfadeRef.current !== loadedIdRef.current) {
      lastCrossfadeRef.current = loadedIdRef.current;
      skipRef.current();
    }
  };
  useEffect(() => {
    const iv = setInterval(() => {
      if (usingLocalRef.current) {
        const a = audioElRef.current;
        if (a && a.duration && isPlaying) fadeFor(a.currentTime, a.duration);
        return;
      }
      const p = playerRef.current;
      if (p && typeof p.getCurrentTime === 'function') {
        try {
          const pos = p.getCurrentTime() || 0;
          setPosition(pos);
          const d = p.getDuration?.() || 0;
          if (d) {
            setDuration(d);
            if (isPlaying) fadeFor(pos, d);
          }
        } catch { /* player not ready */ }
      }
    }, 500);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crossfade, isPlaying]);
  // The next song (or the same one again) starts at full loudness.
  useEffect(() => {
    if (fadedRef.current) { fadedRef.current = false; levelRef.current(1); }
  }, [current?.id, index]);

  // ── cross-pause: another source (radio) claimed the speaker ──
  useEffect(() => {
    const onClaim = (e: Event) => {
      if ((e as CustomEvent).detail !== 'music') { setActive(false); playerRef.current?.pauseVideo?.(); audioElRef.current?.pause(); }
    };
    window.addEventListener('sahrae:audioclaim', onClaim);
    return () => window.removeEventListener('sahrae:audioclaim', onClaim);
  }, []);

  // ── OS MediaSession: now-playing on the lock screen / notification shade with
  //    working transport buttons (phone & tablet; benign elsewhere). Also gives
  //    Android the strongest signal to keep audio alive when backgrounded. ──
  liveRef.current.duration = duration;
  curIdRef.current = current?.id;
  useEffect(() => {
    const ms: any = (navigator as any).mediaSession;
    if (!ms || typeof (window as any).MediaMetadata === 'undefined') return;
    if (!current) { try { ms.metadata = null; ms.playbackState = 'none'; } catch { /* ignore */ } return; }
    const art = current.artworkLarge || current.artwork;
    try {
      ms.metadata = new (window as any).MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: 'Sauti',
        artwork: art ? [
          { src: current.artwork || art, sizes: '256x256', type: 'image/jpeg' },
          { src: art, sizes: '512x512', type: 'image/jpeg' },
        ] : [],
      });
    } catch { /* ignore */ }
  }, [current]);

  useEffect(() => {
    const ms: any = (navigator as any).mediaSession;
    if (!ms) return;
    try { ms.playbackState = active ? (isPlaying ? 'playing' : 'paused') : 'none'; } catch { /* ignore */ }
  }, [isPlaying, active]);

  useEffect(() => {
    const ms: any = (navigator as any).mediaSession;
    if (!ms || typeof ms.setActionHandler !== 'function') return;
    const set = (a: string, h: any) => { try { ms.setActionHandler(a, h); } catch { /* unsupported action */ } };
    set('play', () => { if (usingLocalRef.current) audioElRef.current?.play().catch(() => {}); else playerRef.current?.playVideo?.(); setIsPlaying(true); setActive(true); });
    set('pause', () => { if (usingLocalRef.current) audioElRef.current?.pause(); else playerRef.current?.pauseVideo?.(); setIsPlaying(false); });
    set('previoustrack', () => ctrlRef.current.prev());
    set('nexttrack', () => ctrlRef.current.next());
    set('stop', () => ctrlRef.current.stop());
    set('seekto', (d: any) => { if (d && d.seekTime != null) ctrlRef.current.seek(d.seekTime); });
    set('seekforward', (d: any) => ctrlRef.current.seek(Math.min(liveRef.current.duration || 1e9, liveRef.current.position + ((d && d.seekOffset) || 10))));
    set('seekbackward', (d: any) => ctrlRef.current.seek(Math.max(0, liveRef.current.position - ((d && d.seekOffset) || 10))));
    return () => ['play', 'pause', 'previoustrack', 'nexttrack', 'stop', 'seekto', 'seekforward', 'seekbackward'].forEach((a) => set(a, null));
  }, []);

  useEffect(() => {
    const ms: any = (navigator as any).mediaSession;
    if (!ms || typeof ms.setPositionState !== 'function' || !duration || !isFinite(duration)) return;
    // The OS runs the clock on from here; it needs telling only when the song, length or
    // play state changes (and on a seek, below), not every tick.
    try { ms.setPositionState({ duration, position: Math.min(liveRef.current.position, duration), playbackRate: isPlaying ? 1 : 0 }); } catch { /* ignore */ }
  }, [duration, isPlaying, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The app's media service (MediaPlaybackService.java): the mini player in
  //    the notification shade and on the lock screen, and Bluetooth earbud
  //    buttons, which call back into window.__sauti. It also keeps the app
  //    running as a media app, so music and podcasts carry on in other apps.
  //    Told what is playing on every change, with the position for the
  //    progress bar, and again as the app goes to the background. ──
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const report = () => {
      const on = active && !!current;
      const art = current ? (current.artworkLarge || current.artwork || '') : '';
      const q = on
        ? `on=1&playing=${isPlaying ? 1 : 0}&title=${encodeURIComponent(current!.title)}&artist=${encodeURIComponent(current!.artist)}`
          + `&art=${encodeURIComponent(art)}&pos=${Math.floor((liveRef.current.position || 0) * 1000)}&dur=${Math.floor((liveRef.current.duration || 0) * 1000)}`
        : 'on=0';
      fetch(`https://localhost/__bgaudio?${q}`).catch(() => {});
    };
    report();
    document.addEventListener('visibilitychange', report);
    return () => document.removeEventListener('visibilitychange', report);
  }, [current, isPlaying, active]);
  // The length arrives after the track starts: send it once it is known.
  const reportedDur = useRef(0);
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !active || !current || !duration || Math.abs(duration - reportedDur.current) < 1) return;
    reportedDur.current = duration;
    fetch(`https://localhost/__bgaudio?on=1&playing=${isPlaying ? 1 : 0}&title=${encodeURIComponent(current.title)}&artist=${encodeURIComponent(current.artist)}`
      + `&art=${encodeURIComponent(current.artworkLarge || current.artwork || '')}&pos=${Math.floor(liveRef.current.position * 1000)}&dur=${Math.floor(duration * 1000)}`).catch(() => {});
  }, [duration]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The list as chosen, for putting it back when shuffle goes off. */
  const unshuffledRef = useRef<Track[] | null>(null);
  const startQueue = (tracks: Track[], startIndex: number, source: string, deal: boolean) => {
    // A new selection is a fresh attempt; the previous failure is no longer news.
    setPlaybackError(null);
    restoredRef.current = null;
    if (!tracks.length) return;
    haptics.press();
    setActive(true);
    setBuffering(true);
    setQueueSource(source);
    extendingRef.current = null;
    const first = Math.max(0, Math.min(startIndex, tracks.length - 1));
    // The same song as the one loaded: from the start, and playing (owner, 2026-12-08:
    // "start radio and play song ... dont work at all").
    const target = deal ? null : tracks[first];
    if (target && loadedIdRef.current === target.id) loadedIdRef.current = null;
    unshuffledRef.current = deal ? tracks : null;
    setQueue(deal ? dealQueue(tracks, first) : tracks);
    setIndex(deal ? 0 : first);
  };
  // Keep the queue (a window around the song) for the next visit; cleared by Stop.
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        if (!queue.length) { localStorage.removeItem(QUEUE_KEY); return; }
        const from = Math.max(0, index - 20);
        localStorage.setItem(QUEUE_KEY, JSON.stringify({ q: queue.slice(from, index + 100), i: index - from, src: queueSource === 'DJ' ? '' : queueSource }));
      } catch { /* storage full or blocked: the queue just is not kept */ }
    }, 800);
    return () => window.clearTimeout(t);
  }, [queue, index, queueSource]);
  useEffect(() => {
    let saved: { q?: Track[]; i?: number; src?: string } | null = null;
    try { saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || 'null'); } catch { saved = null; }
    const q = Array.isArray(saved?.q) ? saved!.q.filter((t) => t && typeof t.id === 'string' && t.title) : [];
    if (!q.length) return;
    const i = Math.max(0, Math.min(Number(saved!.i) || 0, q.length - 1));
    restoredRef.current = q[i].id;
    loadedIdRef.current = q[i].id;
    listenRef.current = { t: null, heard: 0, last: -1 };
    setQueueSource(saved!.src || '');
    setQueue(q); setIndex(i); setActive(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playQueue = (tracks: Track[], startIndex = 0, source = '', startAt = 0) => {
    const first = tracks[Math.max(0, Math.min(startIndex, tracks.length - 1))];
    startAtRef.current = first && startAt > 1 ? { id: first.id, at: startAt } : null;
    // A new list ends a watch-only video: back to the listener's own Song or Video choice.
    if (videoOnceRef.current) {
      videoOnceRef.current = false;
      let kept = false; try { kept = localStorage.getItem('sahrae.music.videoMode.v1') === '1'; } catch { /* storage unavailable */ }
      setVideoModeState(kept); videoModeRef.current = kept;
    }
    return startQueue(tracks, startIndex, source, shuffle);
  };
  const playShuffled = (tracks: Track[], source = '') => {
    setShuffle(true);
    startQueue(tracks, Math.floor(Math.random() * tracks.length), source, true);
  };
  const addToQueue = (t: Track) => {
    haptics.tap(); setActive(true);
    setQueue((prev) => { if (!prev.length) { setIndex(0); return [t]; } return [...prev, t]; });
  };
  const playNext = (t: Track) => {
    haptics.tap(); setActive(true);
    setQueue((prev) => { if (!prev.length) { setIndex(0); return [t]; } const n = [...prev]; n.splice(index + 1, 0, t); return n; });
  };
  const insertInQueue = (t: Track, after: number) => {
    setActive(true);
    setQueue((prev) => { if (!prev.length) { setIndex(0); return [t]; } const n = [...prev]; n.splice(Math.min(n.length, index + 1 + Math.max(0, after)), 0, t); return n; });
  };
  // Song Radio (spec §1.3.5): start the seed instantly, then extend into a
  // diversified ~50-track radio from its related-tracks graph. The seed stays at
  // index 0 so playback never restarts when the radio fills in.
  // A song likely to be chosen (pointed at, focused, next in the queue) waits in the
  // standby player. Not on Data Saver, nor while Sahrae is in the background.
  const preloadTrack = (t: Track, now = false) => {
    warmPlayerRef.current();
    if (!t || t.audioUrl || t.scStream || t.isPodcast || isDataSaver() || isAway()) return;
    // A weak device (most TV boxes) has no second player, but the song is still matched now,
    // so pressing Play only has to start it (owner, 2026-12-14: "clicking play should be instant").
    if (document.documentElement.classList.contains('low-gfx')) {
      if (t.id.startsWith('dz:')) { window.clearTimeout(preloadTimerRef.current); preloadTimerRef.current = window.setTimeout(() => { void resolveYt(t).catch(() => null); }, 200); }
      return;
    }
    window.clearTimeout(preloadTimerRef.current);
    preloadTimerRef.current = window.setTimeout(async () => {
      const id = t.id.startsWith('dz:') ? await resolveYt(t).catch(() => null) : t.id;
      if (!id) return;
      // Matched once: the queue keeps it, so choosing the song does not match it again.
      if (id !== t.id) setQueue((prev) => (prev.some((x) => x.id === t.id) ? prev.map((x) => (x.id === t.id ? { ...x, id } : x)) : prev));
      prefetchHifi(id, t.duration);
      // In Video mode the next song's video is what will be wanted.
      const mv = videoModeRef.current ? await musicVideoFor(id, t, [(q) => ytmusic.searchVideosRaw(q)], notWatchable).catch(() => null) : null;
      preloadRef.current(mv || id);
    }, now ? 0 : 200);
  };
  lateNextRef.current = () => { const nx = queue[index + 1]; if (nx) preloadTrack(nx); };
  // The next song, once this one has been playing a moment: Next and the song's end then start at once.
  const nextId = queue[index + 1]?.id;
  useEffect(() => {
    if (!isPlaying || !nextId) return;
    const t = window.setTimeout(() => { const nx = queue[index + 1]; if (nx) preloadTrack(nx); }, 3000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, isPlaying, nextId]);
  // ── Sauti DJ (djCore.ts decides; dj.ts finds new songs and speaks) ──
  const djActive = () => queueSource === 'DJ' && !!djRef.current;
  const djRemember = (r: NonNullable<typeof djRef.current>, seg: DjSegment) => {
    for (const t of seg.tracks) r.seg.set(djKey(t.artist, t.title), seg);
  };
  const extendDj = (append: (list: Track[]) => void): boolean => {
    const r = djRef.current;
    if (!r) return false;
    const seg = nextSegment(r.songs, r.fresh, r.state);
    if (!seg) return false;
    djRemember(r, seg);
    append(seg.tracks);
    return true;
  };
  const [djStyle, setDjStyleState] = useState<DjStyle>(djStyleNow);
  /** New songs for the set: the listener's artists' stations, or, around the world, scenes they do not play. */
  const djFind = (songs: Map<string, DjSong>, style: DjStyle) => {
    const mine = topArtists(songs, 4);
    const artists = mine.length ? mine : (loadPicks()?.artists.map((a) => a.name).slice(0, 4) || []);
    if (style === 'world') return djWorldDiscoveries(topArtists(songs, 40), stationCtx());
    return djDiscoveries(artists, stationCtx());
  };
  const setDjStyle = (style: DjStyle) => {
    saveDjStyle(style);
    setDjStyleState(style);
    const r = djRef.current;
    if (!r || queueSource !== 'DJ') return;
    const was = r.state.style;
    r.state.style = style;
    // What comes next follows the new style at once; the song playing plays on.
    const replan = () => {
      if (djRef.current !== r) return;
      const seg = nextSegment(r.songs, r.fresh, r.state);
      if (!seg) return;
      djRemember(r, seg);
      extendingRef.current = null;
      setQueue((prev) => [...prev.slice(0, index + 1), ...seg.tracks]);
    };
    if ((was === 'world') !== (style === 'world')) {
      void djFind(r.songs, style).then((list) => { if (djRef.current === r) { r.fresh = list; replan(); } }).catch(() => {});
    } else replan();
  };
  const startDj = async (styleIn?: DjStyle): Promise<boolean> => {
    djQuiet();
    const style = styleIn || djStyle;
    if (styleIn && styleIn !== djStyle) { saveDjStyle(styleIn); setDjStyleState(styleIn); }
    const songs = indexLibrary({
      liked: likedTracks,
      playlists: playlists.map((p) => ({ name: p.name, tracks: p.tracks })),
      recent: recentlyPlayed,
      seeds: tasteSeeds,
      log: readLog(),
    });
    const r = { state: newDjState(style), songs, fresh: [] as DjFresh[], seg: new Map<string, DjSegment>(), said: new Set<string>() };
    djRef.current = r;
    // While the set is being put together the old queue keeps playing; a song change in
    // it must not drop this DJ (QA: Discover said "Nothing to play yet").
    djStartingRef.current = r;
    try {
    // New songs from the listener's own artists (or, before any history, the ones they picked;
    // around the world, scenes they have never played). The set starts at once with what is
    // to hand; the run after it, and every one after that, has the new songs threaded in.
    const finding = djFind(songs, style).then((list) => { if (djRef.current === r) r.fresh = list; }).catch(() => {});
    // Discover and around the world open with something new, so they wait for it (briefly).
    if (style === 'discover' || style === 'world') await Promise.race([finding, new Promise((ok) => setTimeout(ok, 6000))]);
    if (djRef.current !== r) return false;
    let first = nextSegment(songs, r.fresh, r.state);
    if (!first) { await finding; if (djRef.current !== r) return false; first = nextSegment(songs, r.fresh, r.state); }
    if (!first) { djRef.current = null; return false; }
    djRemember(r, first);
    if (r.fresh.length) {
      const second = nextSegment(songs, r.fresh, r.state);
      if (second) djRemember(r, second);
      startQueue([...first.tracks, ...(second?.tracks || [])], 0, 'DJ', false);
    } else {
      startQueue(first.tracks, 0, 'DJ', false);
      void finding.then(() => {
        if (djRef.current !== r) return;
        const second = nextSegment(songs, r.fresh, r.state);
        if (!second) return;
        djRemember(r, second);
        setQueue((prev) => [...prev, ...second.tracks]);
      });
    }
    return true;
    } finally { if (djStartingRef.current === r) djStartingRef.current = null; }
  };
  const djSwitch = () => {
    const r = djRef.current, c = queue[index];
    if (!r || queueSource !== 'DJ') return;
    const now = c ? r.seg.get(djKey(c.artist, c.title))?.kind : undefined;
    // Another kind of run; where the library has no other kind yet, a fresh run of this one.
    const seg = nextSegment(r.songs, r.fresh, r.state, Date.now(), now) || nextSegment(r.songs, r.fresh, r.state);
    if (!seg) return;
    djRemember(r, seg);
    listenRef.current.neutral = true; // switching the run is not a skip of this artist
    haptics.tap();
    djQuiet();
    extendingRef.current = null;
    setQueue((prev) => [...prev.slice(0, index + 1), ...seg.tracks]);
    setIndex(index + 1);
  };
  // The run playing now, shown; its first song introduced, once, as it starts.
  useEffect(() => {
    const r = djRef.current, c = queue[index];
    if (queueSource !== 'DJ' || !r) { setDj(null); if (r && queueSource !== 'DJ' && djStartingRef.current !== r) { djRef.current = null; djQuiet(); } return; }
    if (!c) return;
    const seg = r.seg.get(djKey(c.artist, c.title));
    if (!seg) return;
    setDj((d) => (d && d.line === seg.line ? d : { title: seg.title, line: seg.line, kind: seg.kind }));
    const head = seg.tracks[0];
    if (!isPlaying || r.said.has(seg.line) || djKey(head.artist, head.title) !== djKey(c.artist, c.title)) return;
    r.said.add(seg.line);
    if (!djVoiceOn()) return;
    duckRef.current(true);
    void djSay(seg.line).finally(() => { if (djRef.current === r) duckRef.current(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, isPlaying, queueSource]);

  // What the station knows of the listener: the artists of their liked songs, this session's skips.
  const stationCtx = () => ({ liked: likedTracks.map((t) => t.artist), sessionSkips: sessionSkipsRef.current });
  const startRadio = (seed: Track) => {
    if (!seed) return;
    const sid = seed.id;
    if (current && (current.id === sid || songKey(current.artist, current.title) === songKey(seed.artist, seed.title))) {
      // Already this song: it plays on (from where it is), its radio follows it, and the
      // player opens on it so the radio is seen arriving in Up next.
      haptics.press();
      setQueueSource(`${seed.title} Radio`);
      extendingRef.current = null;
      setQueue([current]); setIndex(0);
      if (!isPlaying) { try { if (usingLocalRef.current) audioElRef.current?.play().catch(() => {}); else playerRef.current?.playVideo?.(); } catch { /* ignore */ } }
      setExpanded(true);
    } else {
      playQueue([seed], 0, `${seed.title} Radio`);
    }
    (async () => {
      const head = current && (current.id === sid || songKey(current.artist, current.title) === songKey(seed.artist, seed.title)) ? current : seed;
      const onRadio = (radio: Track[]) => setQueue((prev) => (prev.length && (prev[0]?.id === sid || sameTrack(prev[0], head)) ? [prev[0], ...radio.filter((t) => t.id !== sid && !sameTrack(t, head))] : prev));
      // The catalogue first (upNext.ts): related artists' songs, each song once, no versions.
      const cat = await upNext(seed, new Set([songBase(seed.title), ...recentlyPlayed.slice(0, 15).map((t) => songBase(t.title))]), 49, stationCtx()).catch(() => []);
      if (cat.length >= 8) { onRadio([seed, ...cat.map((t) => ({ ...asTrack(t), via: 'radio' as const }))]); return; }
      const have = new Set<string>([sid]);
      const avoid = new Set([songBase(seed.title)]);
      const pool: Track[] = [];
      const take = (list: Track[]) => {
        for (const t of list) {
          if (!t || have.has(t.id) || isVersion(t.title) || avoid.has(songBase(t.title))) continue;
          have.add(t.id); avoid.add(songBase(t.title)); pool.push(t);
        }
      };
      take(await ytmusic.related(sid).catch(() => [] as Track[]));
      if (pool.length < 20 && seed.artist) take(await ytmusic.search(`${seed.artist} mix`).catch(() => [] as Track[]));
      if (pool.length < 10) take(await ytmusic.search('top hits 2026').catch(() => [] as Track[]));
      if (!pool.length) return;
      const radio = songRadio(seed, pool, 50);
      onRadio(radio);
    })();
  };
  const removeFromQueue = (i: number) => {
    if (i === index) return;
    setQueue((prev) => prev.filter((_, k) => k !== i));
    if (i < index) setIndex((x) => x - 1);
  };
  const jumpTo = (i: number) => { haptics.tap(); setIndex(i); };

  const reorderQueue = (startIndex: number, endIndex: number) => {
    if (startIndex === endIndex || startIndex < 0 || endIndex < 0) return;
    setQueue((prev) => {
      const result = Array.from(prev);
      if (startIndex >= result.length || endIndex >= result.length) return prev;
      const [removed] = result.splice(startIndex, 1);
      result.splice(endIndex, 0, removed);
      
      // Update index if the playing song moved
      if (index === startIndex) {
        setIndex(endIndex);
      } else if (index > startIndex && index <= endIndex) {
        setIndex((i) => i - 1);
      } else if (index < startIndex && index >= endIndex) {
        setIndex((i) => i + 1);
      }
      return result;
    });
  };

  const clearQueue = () => {
    setQueue((prev) => {
      const active = prev[index];
      setIndex(0);
      return active ? [active] : [];
    });
  };

  const toggle = () => {
    if (!current) return;
    haptics.tap();
    if (restoredRef.current && restoredRef.current === current.id) {
      // The queue put back after a reload: its song loads (and plays) now.
      restoredRef.current = null; loadedIdRef.current = null;
      setPlaybackError(null); setBuffering(true);
      setQueue((q) => [...q]);
      return;
    }
    if (usingLocalRef.current) {
      const a = audioElRef.current; if (!a) return;
      if (a.paused) a.play().catch(() => {}); else a.pause();
      return;
    }
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) p.pauseVideo?.(); else p.playVideo?.();
  };

  // Stop entirely + dismiss the player (e.g. "I want to watch something else").
  const stop = () => {
    haptics.tap();
    try { playerRef.current?.stopVideo?.(); } catch { /* ignore */ }
    try { const a = audioElRef.current; if (a) { a.pause(); a.removeAttribute('src'); } } catch { /* ignore */ }
    usingLocalRef.current = false;
    loadedIdRef.current = null;
    extendingRef.current = null;
    setIsPlaying(false); setActive(false); setExpanded(false);
    setQueue([]); setIndex(0); setPosition(0); setDuration(0);
  };

  const prev = () => {
    if (usingLocalRef.current) {
      const a = audioElRef.current;
      if (a && a.currentTime > 3) { a.currentTime = 0; return; }
    } else {
      const p = playerRef.current;
      if (p && p.getCurrentTime && p.getCurrentTime() > 3) { p.seekTo?.(0, true); return; }
    }
    if (!queue.length) return;
    haptics.tap();
    let ni = index - 1;
    if (ni < 0) ni = repeat === 'all' ? queue.length - 1 : 0;
    setIndex(ni);
  };

  reloadCurrentRef.current = () => {
    const c = queue[index];
    if (!c || c.audioUrl || c.isPodcast || c.id.startsWith('dz:') || downloads.has(c.id) || engineRef.current !== c.id || videoModeRef.current) return;
    // Heard all the way: the other engine takes over once it is playing at the same moment.
    if (hifiWanted() && !usingLocalRef.current) void hifiSrc(c.id, 60_000, c.duration).then((src) => { if (src && loadedIdRef.current === c.id && !usingLocalRef.current && hifiWanted() && !videoModeRef.current) moveToFile(src, c); });
    else if (!hifiWanted() && usingLocalRef.current) handoverRef.current(c.id, (how) => { if (how === 'refused' || how === 'late') { const at = audioElRef.current?.currentTime || 0; applyLocal(null, c); if (at > 3) window.setTimeout(() => seekRef.current(at), 2500); } });
  };

  // Switching the equaliser on or off moves the song to the engine it can shape. Only the app
  // has that engine (hifiAudio.ts); on the web the song stays in YouTube's player either way, so
  // reloading it there only restarted the song (found 2026-12-06 with the quick Bass + button).
  useEffect(() => {
    const on = () => { if (hifiAvailable()) reloadCurrentRef.current(); };
    window.addEventListener(EQ_CHANGE, on);
    return () => window.removeEventListener(EQ_CHANGE, on);
  }, []);

  const seek = (sec: number) => {
    if (usingLocalRef.current) { const a = audioElRef.current; if (a) try { a.currentTime = sec; } catch { /* ignore */ } }
    else playerRef.current?.seekTo?.(sec, true);
    setPosition(sec);
    try {
      const ms: any = (navigator as any).mediaSession;
      const d = liveRef.current.duration;
      if (ms?.setPositionState && d && isFinite(d)) ms.setPositionState({ duration: d, position: Math.min(sec, d), playbackRate: 1 });
    } catch { /* ignore */ }
  };
  const seekRef = useRef(seek);
  seekRef.current = seek;
  // Playback speed (podcasts and books). Applies to whichever engine is active, and is
  // kept for the kind of thing playing (services/listenRate.ts), so a song after a fast
  // podcast plays at 1x and the podcast is fast again next time.
  const setRate = (n: number) => {
    const kind = rateKind(liveCurrentRef.current, queueSourceRef.current);
    if (kind === 'song') n = 1;
    keepRate(kind, n);
    wantRateRef.current = n;
    try { playerRef.current?.setPlaybackRate?.(n); } catch { /* ignore */ }
    // defaultPlaybackRate too: loading the next chapter or episode resets the
    // rate to the default, which put an audiobook back to normal speed each chapter.
    try { const a = audioElRef.current; if (a) { a.defaultPlaybackRate = n; a.playbackRate = n; } } catch { /* ignore */ }
  };
  // Only what is still to come is dealt or put back: the song playing carries on.
  const toggleShuffle = () => {
    haptics.tap();
    const on = !shuffle;
    setShuffle(on);
    if (on) {
      unshuffledRef.current = queue;
      const upcoming = queue.slice(index + 1);
      const heard = new Set(queue.slice(0, index + 1).map((t) => songKey(t.artist, t.title)));
      setQueue([...queue.slice(0, index + 1), ...shuffled(onePerPlay(upcoming.filter((t) => !heard.has(songKey(t.artist, t.title)))))]);
      return;
    }
    const was = unshuffledRef.current;
    unshuffledRef.current = null;
    const now = queue[index];
    if (!was || !now) return;
    const keyOf = (t: Track) => songKey(t.artist, t.title);
    const pos = was.findIndex((t) => keyOf(t) === keyOf(now));
    if (pos < 0) return;
    // Songs radio added while shuffled stay at the end.
    const original = new Set(was.map(keyOf));
    setQueue([...was.slice(0, pos), now, ...was.slice(pos + 1), ...queue.filter((t) => !original.has(keyOf(t)))]);
    setIndex(pos);
  };
  const toggleAutoplay = () => { haptics.tap(); setAutoplay((s) => !s); };
  const cycleRepeat = () => { haptics.tap(); setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')); };

  // One song is one song (QA, 2026-12-10): a catalogue song takes its YouTube id once it
  // plays, so liking it in Now Playing and again from search kept two copies, and the
  // hearts disagreed. Liked, and a playlist's "already in", match by sameTrack.
  const toggleLike = (t: Track) => {
    haptics.tap();
    setLikedTracks((prev) => {
      const exists = prev.some((x) => sameTrack(x, t));
      const nextList = exists ? prev.filter((x) => !sameTrack(x, t)) : [t, ...prev];
      try { localStorage.setItem(LIKED_KEY, JSON.stringify(nextList)); } catch { /* ignore */ }
      return nextList;
    });
  };
  const isLiked = (t: Track | string) => likedTracks.some((x) => (typeof t === 'string' ? x.id === t : sameTrack(x, t)));

  // Keep the MediaSession handlers pointed at the latest control closures.
  ctrlRef.current = { next, prev, stop, seek };

  // Expose controls to the native background service so headset / earbud /
  // lock-screen media buttons (next, prev, play, pause) drive the player.
  (window as unknown as { __sauti?: unknown }).__sauti = {
    play: () => { try { if (usingLocalRef.current) audioElRef.current?.play(); else playerRef.current?.playVideo?.(); } catch { /* ignore */ } setIsPlaying(true); setActive(true); },
    pause: () => { try { if (usingLocalRef.current) audioElRef.current?.pause(); else playerRef.current?.pauseVideo?.(); } catch { /* ignore */ } setIsPlaying(false); },
    toggle, next, prev, stop,
    seek: (s: number) => { if (isFinite(s) && s >= 0) seek(s); },
  };

  // A podcast file or SoundCloud stream has no video; only YouTube-backed tracks do.
  const canShowVideo = !!current && !current.audioUrl && !current.scStream;

  // Video mode plays the song's own music video when the song upload is only its audio
  // with the cover for a picture (musicVideo.ts), from the same moment; leaving Video
  // mode goes back to the song upload, as YouTube Music's switch does.
  // Whether Video mode has a moving picture to show: 'video' (the music video, or a song
  // upload that is one), 'none' (only the cover: the visualiser shows instead), 'looking'.
  const [songVideo, setSongVideo] = useState<'looking' | 'video' | 'none'>('looking');
  const curForMv = queue[index];
  const notWatchable = (id: string) => isRefused(id) || stillsRef.current.has(id);
  useEffect(() => {
    const c = curForMv;
    if (!c || c.isPodcast) return;
    if (c.audioUrl || c.scStream || downloads.has(c.id)) { setSongVideo('none'); return; }
    if (c.id.startsWith('dz:')) { setSongVideo('looking'); return; }
    let live = true, wait = 0;
    const searches = [(q: string) => ytmusic.searchVideosRaw(q), (q: string) => ytmusic.searchVideosOfficial(q)];
    // Once the song itself is loaded, and with nothing else being changed.
    const whenLoaded = (go: () => void, tries = 0) => {
      if (!live) return;
      if (loadedIdRef.current === c.id && engineRef.current === c.id && (usingLocalRef.current || ytIdRef.current)) { go(); return; }
      if (tries < 40) wait = window.setTimeout(() => whenLoaded(go, tries + 1), 250);
    };
    if (!videoMode) {
      whenLoaded(() => {
        if (usingLocalRef.current || ytIdRef.current === c.id) { dropHandoverRef.current(); return; }
        // Listening again: the video's sound goes on until the song is playing in its place.
        const back = () => handoverRef.current(c.id, (how) => {
          if (!live || how === 'ok' || how === 'dropped') return;
          playerRef.current?.loadVideoById(c.id, liveRef.current.position);
        });
        const src = hifiWanted() ? hifiState(c.id) : 'none';
        if (src === 'ready') void hifiSrc(c.id, 50, c.duration).then((s) => { if (live) { if (s) moveToFile(s, c); else back(); } });
        else back();
      });
      return () => { live = false; window.clearTimeout(wait); };
    }
    // Data Saver: the visualiser, which costs nothing, rather than a video stream.
    if (isDataSaver()) { setSongVideo('none'); return; }
    // Started as its video already (the video was known when the song came up).
    const known = knownVideo(c.id, notWatchable);
    setSongVideo(known && engineRef.current === c.id && ytIdRef.current === known && !usingLocalRef.current ? 'video' : 'looking');
    const watch = (mv: string | null, again = 0) => {
      if (!live) return;
      if (!mv) { setSongVideo('none'); return; }
      whenLoaded(() => {
        if (ytIdRef.current === mv && !usingLocalRef.current) { setSongVideo('video'); return; }
        // The song plays on, heard, until the video is playing at the same moment.
        handoverRef.current(mv, (how) => {
          if (!live) return;
          if (how === 'ok') { setSongVideo('video'); return; }
          if (how === 'dropped' && again < 3) { watch(mv, again + 1); return; }
          if ((how === 'refused' || how === 'still') && again < 4) { void musicVideoFor(c.id, c, searches, notWatchable).then((next) => watch(next, again + 1)); return; }
          setSongVideo('none');
        }, true);
      });
    };
    videoRefusedRef.current = (id) => {
      setSongVideo('looking');
      playerRef.current?.loadVideoById(c.id, liveRef.current.position);
      const next = knownVideo(c.id, (x) => x === id || notWatchable(x));
      if (next) watch(next, 1); else setSongVideo('none');
    };
    void musicVideoFor(c.id, c, searches, notWatchable).then((mv) => watch(mv));
    return () => { live = false; window.clearTimeout(wait); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoMode, curForMv?.id]);

  // The video is found while the song plays, so Video has only to start it. With Now Playing
  // open, where the switch is; not on Data Saver.
  useEffect(() => {
    const c = curForMv;
    if (!c || !expanded || !isPlaying || c.isPodcast || c.audioUrl || c.scStream || c.id.startsWith('dz:') || isDataSaver()) return;
    const t = window.setTimeout(() => {
      void musicVideoFor(c.id, c, [(q) => ytmusic.searchVideosRaw(q)], notWatchable);
    }, 1200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curForMv?.id, expanded, isPlaying]);
  // On a weak device the standby holds nothing else (preloadTrack), so with Now Playing open it
  // holds this song's other version: Video, or Song again, then has only to start. Given back when
  // Now Playing closes or Sahrae is left; never on the smallest devices.
  useEffect(() => {
    const c = curForMv;
    const weak = weakDevice();
    if (!expanded || (weak ? tinyMemory() : !roomy())) { twoPlayersRef.current = false; return; }
    twoPlayersRef.current = weak;
    const free = () => { if (isAway()) { if (weak) freeStandbyRef.current(); else freeOtherRef.current(); } };
    window.addEventListener('sahrae:away', free);
    let live = true;
    const t = window.setTimeout(async () => {
      if (!c || !isPlaying || c.isPodcast || c.audioUrl || c.scStream || c.id.startsWith('dz:') || isDataSaver() || isAway()) return;
      const other = videoMode ? c.id : await musicVideoFor(c.id, c, [(q) => ytmusic.searchVideosRaw(q)], notWatchable).catch(() => null);
      if (live && other && other !== ytIdRef.current) preloadOtherRef.current(other);
    }, 300); // at once: YouTube's player itself takes seconds to load on a slow phone
    const near = window.setInterval(() => followRef.current(), 8000);
    return () => { live = false; window.clearTimeout(t); window.clearInterval(near); window.removeEventListener('sahrae:away', free); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curForMv?.id, expanded, isPlaying, videoMode]);
  useEffect(() => { if (!expanded && weakDevice()) { const t = window.setTimeout(() => { if (!twoPlayersRef.current) freeStandbyRef.current(); }, 1500); return () => window.clearTimeout(t); } }, [expanded]);
  useEffect(() => { if (!expanded && !weakDevice()) { const t = window.setTimeout(() => freeOtherRef.current(), 1500); return () => window.clearTimeout(t); } }, [expanded]);
  /** The switch is pointed at or focused: the other version waits in the standby player. */
  const warmVideo = () => {
    const c = curForMv;
    if (!c || c.isPodcast || videoModeRef.current || isDataSaver() || isAway() || document.documentElement.classList.contains('low-gfx')) return;
    const mv = knownVideo(c.id, notWatchable);
    if (mv && mv !== c.id) preloadOtherRef.current(mv);
  };

  // Position the one YouTube player over the Now Playing slot, or park it back
  // at 1×1. Driven by the slot's geometry — ResizeObserver for layout changes,
  // a capturing scroll listener because Now Playing scrolls inside its own
  // element — rather than a per-frame loop that would run for as long as a
  // song plays.
  useEffect(() => {
    const host = playerHostRef.current;
    const frame = framesRef.current?.active() || (document.getElementById('sahrae-yt') as HTMLIFrameElement | null);
    if (!host || !frame) return;
    const other = framesRef.current?.standby();
    if (other) { other.style.width = '1px'; other.style.height = '1px'; }

    const park = () => {
      Object.assign(host.style, {
        left: '', top: '', right: '0px', bottom: '0px', width: '1px', height: '1px',
        opacity: '0', zIndex: '-1', borderRadius: '0px', boxShadow: 'none',
      });
      frame.style.width = '1px';
      frame.style.height = '1px';
    };

    const show = videoMode && canShowVideo && expanded && !!videoSlot && !videoCovered;
    if (!show || !videoSlot) { park(); return; }

    const place = () => {
      const r = videoSlot.getBoundingClientRect();
      Object.assign(host.style, {
        right: '', bottom: '',
        left: `${Math.round(r.left)}px`, top: `${Math.round(r.top)}px`,
        width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px`,
        // Above the Now Playing sheet (z-120), below its queue/lyrics panel (z-125).
        opacity: '1', zIndex: '121', borderRadius: videoSlot.dataset.full ? '0px' : '24px',
        boxShadow: videoSlot.dataset.full ? 'none' : '0 18px 48px rgba(0,0,0,.45)', overflow: 'hidden',
      });
      frame.style.width = '100%';
      frame.style.height = '100%';
    };

    place();
    const ro = new ResizeObserver(place);
    ro.observe(videoSlot);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    // The slot can also move without resizing or scrolling — the sheet's
    // entrance transform, a title wrapping once artwork loads — and nothing above
    // reports that. Opening straight into Watch left the video 13px off for
    // several seconds. So while the video is visible, check the slot each frame:
    // one rect read, and styles are only written when it has actually moved.
    let raf = 0;
    let last = '';
    const follow = () => {
      const r = videoSlot.getBoundingClientRect();
      const sig = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
      if (sig !== last) { last = sig; place(); }
      raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
      park();
    };
  }, [videoMode, canShowVideo, expanded, videoSlot, current?.id, videoCovered, frameSwap]);

  return (
    <Ctx.Provider
      value={{
        queue, index, current, isPlaying, duration, shuffle, repeat, expanded, buffering, active,
        autoplay, toggleAutoplay, queueSource,
        playQueue, playShuffled, addToQueue, playNext, insertInQueue, startRadio, removeFromQueue, jumpTo,
        toggle, stop, next, prev, seek, setRate, toggleShuffle, cycleRepeat, toggleLike, isLiked,
        likedTracks, setExpanded,
        videoMode, setVideoMode, canShowVideo, songVideo, setVideoSlot, setVideoCovered,
        dj, startDj, djSwitch, djStyle, setDjStyle,
        warmPlayer: () => warmPlayerRef.current(),
        preloadTrack, warmVideo,
        playlists, recentlyPlayed, tasteSeeds, onboarded, addTasteSeeds, completeOnboarding,
        eqReachable,
        playbackError, clearPlaybackError: () => setPlaybackError(null),
        createPlaylist, importPlaylist, deletePlaylist, renamePlaylist, addToPlaylist, removeFromPlaylist,
        addSheetTrack, openAddSheet, closeAddSheet,
        sleepTimer, setSleepTimer, crossfade, setCrossfade, reorderQueue, clearQueue,
      }}
    >
      {children}
      {/* The YouTube player. Parked at 1×1 for audio (present in the viewport so
          it isn't throttled); moved over the Now Playing slot in video mode by
          the effect above. Pointer events stay off so Sahrae's own controls
          remain the ones that work. */}
      <div ref={playerHostRef} aria-hidden style={{ position: 'fixed', right: 0, bottom: 0, width: 1, height: 1, opacity: 0, pointerEvents: 'none', zIndex: -1, background: '#000', transition: 'border-radius .2s' }}>
        <iframe id="sahrae-yt" title="Sauti audio" allow="autoplay; encrypted-media" style={{ border: 0, width: '1px', height: '1px', position: 'absolute', left: 0, top: 0 }} />
        <iframe id="sahrae-yt2" title="Sauti audio, next" allow="autoplay; encrypted-media" style={{ border: 0, width: '1px', height: '1px', position: 'absolute', left: 0, top: 0 }} />
        <iframe id="sahrae-yt3" title="Sauti audio, other version" allow="autoplay; encrypted-media" style={{ border: 0, width: '1px', height: '1px', position: 'absolute', left: 0, top: 0 }} />
      </div>
    </Ctx.Provider>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function useMusic() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useMusic must be used within a MusicProvider');
  return ctx;
}
