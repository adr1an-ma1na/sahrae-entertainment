import SoundtrackCard from './SoundtrackCard';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { CalendarClock, SkipBack, SkipForward, Volume2, ChevronDown, X, ExternalLink, AlertCircle, Play, RefreshCw, Plus, Check, Maximize, Minimize, MousePointer2, ThumbsUp, ThumbsDown, Download, Server, Waves, ShieldCheck, AlertTriangle, Gauge, Star, Subtitles, RotateCcw, RotateCw, VolumeX } from 'lucide-react';
import TrailerFrame from './ui/TrailerFrame';
import { trailerAllowed } from '../services/hoverPreviewCore';
import { useEffect, useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { fetchMediaDetails, fetchSeasonGroup, MediaDetails, getImageUrl, fetchSimilar, MediaItem, SeasonDetails, fetchSeasonDetails, certificationOf, comingOn } from '../services/tmdb';
import { useWatchProgress } from '../hooks/useWatchProgress';
import { resumePoint, withStartAt, START_AT_SERVERS } from '../services/resume';
import SkipButton, { tellClock } from './SkipButton';
import TvTransport, { type TransportApi } from './ui/TvTransport';
import { isAnime } from '../services/animeProviders';
import { loadSegments, type Segment } from '../services/skipSegments';
import { fetchAnimeSubs } from '../services/animeSubs';
import { readTrackPrefs, saveTrackPrefs, trackFor, applyCueStyle, subsWanted, langCode, withSubs, offers, readShift, saveShift, shiftLabel, SHIFTS, ANIME_SUB_SERVERS, type SubSize } from '../services/trackPrefs';
import { useMyList } from '../hooks/useMyList';
import { loadEq, saveEq, withPreset, PRESET_EXTRAS } from '../services/eq';
import { haptics } from '../services/haptics';
import MovieDownloadModal from './MovieDownloadModal';
import { posterColor, cachedPosterColor } from '../services/posterColor';
import { playerSandbox, isShieldOn, setShieldOn as persistShield, shieldAppliesHere, refusesSandbox, playerReferrer } from '../services/adShield';
import { suppressPopups } from '../services/popupGuard';
import { lockLandscape, unlockOrientation } from '../services/fullscreen';
import CleanPlayer from './CleanPlayer';
import { useRemoved, isRemoved } from '../services/removed';
import { tapCenterOf, canTap, tellFrame, canFrameKick } from '../services/nativeTap';
import TvPointer from './TvPointer';
import { useFrameChoices } from '../hooks/useFrameChoices';
import { hasChoices, hasLanguages, isOriginal, languageKey, honestQuality, type PlayerChoices } from '../services/playerChoices';
import { openLegal } from '../services/consent';
import { canPlayClean, resolveFilmStream, relayUrl, cleanFirst, isCleanOn, setCleanOn } from '../services/cleanStream';
import { isTelevision, tvFocus, tvBackFirst } from '../tv/spatialNavigation';
import TitleLogo from './ui/TitleLogo';
import { TvServerStrip, useTvServerStrip } from './ui/TvServerStrip';
import { NO_START_LIMIT_MS, COUNTDOWN_S, DWELL_MS, QUICK_ABANDON_MS, isPlaybackEvidence, markWorking, markDown, startServer, provenHere, speaks, workedHere, isRecentlyDown } from '../services/serverHealth';
import { reportScreen } from '../services/remote';
import { reportRoomNow } from '../services/room';
import { useServerPool, fill as fillTemplate, label as poolLabel, type PoolServer, leadCount } from '../services/serverPool';
import { useDataSaver, usePicture, announcePlayerSource, canCapVideo, estimateText } from '../services/dataSaver';
import { isUhdLabel, crowdUhd, localUhd, keepUhd, uhdKeys, uhdMarker, seriesKey } from '../services/uhd';
import { isBigScreen } from '../services/deviceTier';
import { SUB_PARAM_SERVERS } from '../services/trackPrefs';
import { readFrameOptions, qualityNote, languageLabel } from '../services/playerChoices';
import { NO_CROWD, crowdChoice, fetchProof, fetchSeasonPlayable, nextServerRanked, reportPlay, titleKey, warmUp, type CrowdChoice, type ProofRow } from '../services/playProof';
import { NO_CC, keepCaptionsOff } from '../services/ytCaptions';
import { fetchSubFiles, subsUrl, type SubFile } from '../services/openSubs';
import { readSharp, saveSharp, stepDown, type SharpLevel, type SharpWhy } from '../services/sharpen';

/** How soon the crowd's answer must arrive to change the opening server; later it would interrupt a loading player. */
const CROWD_FOLLOW_MS = 4000;
/** No-start wait when another server is proven on this title: a known way out is worth taking sooner. */
const PROVEN_ALTERNATIVE_LIMIT_MS = 20000;
/** How long a server's page gets to load before it is reloaded once, then left (owner's call, 2026-10-25: 20 s). */
const SERVER_LOAD_MS = 20000;
/** Seconds between an episode ending and the next one starting by itself. */
const UP_NEXT_S = 3;
/** In full screen, how long the controls stay after the last touch, movement or key (Netflix: about 3 s). */
const BAR_IDLE_MS = 3500;

interface PlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mediaId: number | null;
  mediaType: 'movie' | 'tv' | null;
  startInInfo?: boolean;
  initialSeason?: number;
  initialEpisode?: number;
  playTrailer?: boolean;
}

/** Back up to the picture: at once with a remote (a TV redraws a long eased scroll slowly), eased by touch and mouse. */
function toPictureTop() {
  const tv = document.documentElement.classList.contains('tv-mode');
  document.getElementById('player-modal-container')?.scrollTo({ top: 0, behavior: tv ? 'auto' : 'smooth' });
}

/** True when `src` is the provider's frame or a frame inside it. */
function fromFrame(root: Window | null | undefined, src: MessageEventSource | null): boolean {
  if (!root || !src) return false;
  const within = (w: Window, depth: number): boolean => {
    if (w === src) return true;
    if (depth >= 3) return false;
    try { for (let k = 0; k < w.frames.length; k++) if (within(w.frames[k] as Window, depth + 1)) return true; } catch { /* frame going away */ }
    return false;
  };
  return within(root, 0);
}

const nativeShell = (() => { try { return Capacitor.isNativePlatform(); } catch { return false; } })();
/** Sahrae's own player reached the end of an episode. */
const CLEAN_ENDED = 'sahrae:clean-ended';

export default function PlayerModal({ isOpen, onClose, mediaId, mediaType, startInInfo = false, initialSeason, initialEpisode, playTrailer = false }: PlayerModalProps) {
  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [seasonDetails, setSeasonDetails] = useState<SeasonDetails | null>(null);
  const [similar, setSimilar] = useState<MediaItem[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const modalTrapRef = useFocusTrap<HTMLDivElement>(isOpen);
  // A title not out yet never opens the player, from wherever Play was pressed (QA).
  useEffect(() => {
    if (isPlaying && comingOn(details)) setIsPlaying(false);
  }, [isPlaying, details]);
  const [playingTrailer, setPlayingTrailer] = useState<string | null>(null);
  // The trailer plays on the picture as a title opens, on phones and computers (owner,
  // 2026-12-14: "if I select something on home ... let's just have it pop up play").
  // A TV has its own, behind the rows (TvFocusPreview).
  const [heroPlayingKey, setHeroPlayingKey] = useState<string | null>(null);
  const [heroSound, setHeroSound] = useState(true);
  // Trailers play full screen (owner, 2026-12-09: "when playing trailers on series and movies,
  // let it go into full screen"): their own stage over everything, the browser's real full
  // screen where it allows it, landscape on a phone. Back, Esc or the close button return to
  // the title's page; leaving the browser's full screen does too.
  const trailerStageRef = useRef<HTMLDivElement>(null);
  const trailerOnRef = useRef<string | null>(null);
  trailerOnRef.current = playingTrailer;
  useEffect(() => {
    if (!playingTrailer) return;
    const el = trailerStageRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    let entered = false;
    // The app's window is the whole screen already; a browser goes truly full screen.
    if (el && !nativeShell && !isTelevision() && !(doc.fullscreenElement || doc.webkitFullscreenElement)) {
      try {
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        const p = req?.call(el);
        if (p && typeof p.then === 'function') p.then(() => { entered = true; lockLandscape(); }, () => {});
      } catch { /* the stage still fills the window */ }
    }
    const onFs = () => { if (entered && !(doc.fullscreenElement || doc.webkitFullscreenElement)) setPlayingTrailer(null); };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (fsEl && fsEl === el) { try { (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(document); } catch { /* ignore */ } }
      if (entered) unlockOrientation();
    };
  }, [playingTrailer]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selectedServer, setSelectedServer] = useState(0);
  const [selectedSeason, setSelectedSeason] = useState(initialSeason || 1);
  // The season whose episodes are listed, apart from the one playing (QA, 2026-12-10:
  // looking at Season 2 switched the playing episode to S2 and saved it as watched).
  const [browseSeason, setBrowseSeason] = useState(initialSeason || 1);
  useEffect(() => { setBrowseSeason(selectedSeason); }, [selectedSeason]);
  const [selectedEpisode, setSelectedEpisode] = useState(initialEpisode || 1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [currentMediaId, setCurrentMediaId] = useState<number | null>(mediaId);
  const [currentMediaType, setCurrentMediaType] = useState<'movie' | 'tv' | null>(mediaType);
  const [isSandboxed, setIsSandboxed] = useState(false);
  // Up next: the seconds left before the next episode starts on its own, like
  // Netflix, once this one ends. null when no countdown is running.
  const [upNext, setUpNext] = useState<number | null>(null);
  const upNextTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // An episode's end is acted on once, even though players repeat the news.
  const endHandledRef = useRef(false);
  const [rating, setRating] = useState<'up' | 'down' | null>(null);
  const [showDownload, setShowDownload] = useState(false);
  // Ad Shield: sandboxes the embed on web (the only real popup block a page
  // has). Re-keys the iframe so toggling it takes effect immediately.
  const [shieldOn, setShieldOn] = useState<boolean>(() => isShieldOn());

  // Download = open the REAL VidVault provider page (MovieDownloadModal). The
  // previous build faked this by generating a canvas "offline player" clip and
  // storing it in IndexedDB, so every download played a placeholder instead of
  // the movie. That whole fake path (videoDownloads.download / localUrl / the
  // IndexedDB status polling) is gone; the actual file now comes from VidVault
  // and, in the Android app, is captured by the native DownloadListener into the
  // app's own storage.
  const handleOpenDownload = () => {
    if (!currentMediaId || !currentMediaType || !details) return;
    setShowDownload(true);
  };
  // VidVault is the download provider only — deliberately not in SERVERS.
  const downloadUrl = currentMediaId && currentMediaType
    ? (currentMediaType === 'movie'
        ? `https://vidvault.to/movie/${currentMediaId}`
        : `https://vidvault.to/tv/${currentMediaId}/${selectedSeason}/${selectedEpisode}`)
    : '';
  // Colour lifted from this title's own poster, used to tint the detail header.
  const [headerTint, setHeaderTint] = useState<string | null>(null);
  useEffect(() => {
    const art = details?.poster_path || details?.backdrop_path;
    if (!art) { setHeaderTint(null); return; }
    const url = getImageUrl(art, 'w185'); // small file — fast to fetch and decode
    setHeaderTint(cachedPosterColor(url));
    let alive = true;
    posterColor(url).then((c) => { if (alive) setHeaderTint(c); });
    return () => { alive = false; };
  }, [details?.poster_path, details?.backdrop_path]);

  // Loading indicator + slow-load recovery for the video embed.
  const [videoLoaded, setVideoLoaded] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [slowLoad, setSlowLoad] = useState(false);
  // Audio enhancement (native global EQ / virtualizer — affects the movie audio too).
  const [eqPreset, setEqPreset] = useState<string>(() => loadEq().preset);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [showChoices, setShowChoices] = useState(false);
  // Audio & Subtitles, Netflix's panel (owner, 2026-11-12).
  const [showLangs, setShowLangs] = useState(false);
  const [subSize, setSubSize] = useState<SubSize>(() => readTrackPrefs().size);
  // Skip Intro: the marked parts of what is playing, and how to move past them.
  const [segments, setSegments] = useState<Segment[]>([]);
  const transportRef = useRef<TransportApi | null>(null);
  const cleanSeekRef = useRef<((t: number) => void) | null>(null);
  // The website, on a server that opens at a given second: Skip reloads it there.
  const [jumpAt, setJumpAt] = useState(0);
  const [cleanChoices, setCleanChoices] = useState<PlayerChoices | null>(null);
  const [showAdNotice, setShowAdNotice] = useState(false);
  const [failedServers, setFailedServers] = useState<string[]>([]);
  const [showServerDeadNotice, setShowServerDeadNotice] = useState(false);

  const loadTimerRef = useRef<NodeJS.Timeout | null>(null);
  const slowTimerRef = useRef<NodeJS.Timeout | null>(null);
  const autoRetriedRef = useRef(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const heardRef = useRef(false);
  const engagedRef = useRef(false);
  const noStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const keepTryingRef = useRef<() => void>(() => {});
  // left: seconds to an automatic switch; null = only asking (a player that never reports its playback, on the website).
  const [countdown, setCountdown] = useState<{ from: string; to: string; left: number | null } | null>(null);
  const failedServersRef = useRef<string[]>([]);
  const [switchNotice, setSwitchNotice] = useState<{ from: string; to: string; why?: 'subs' } | null>(null);
  // Anime: started on a server known for English subtitles; and the ones tried for this episode.
  const animeLeadRef = useRef<number | null>(null);
  const subsTriedRef = useRef<{ key: string; ids: string[] }>({ key: '', ids: [] });
  // What other viewers saw play for this exact title (services/playProof.ts).
  const [crowd, setCrowd] = useState<CrowdChoice>(NO_CROWD);
  const crowdRef = useRef<{ choice: CrowdChoice; rows: ProofRow[] }>({ choice: NO_CROWD, rows: [] });
  const [seasonPlayable, setSeasonPlayable] = useState<Set<number>>(() => new Set());
  const [dataSaver, setDataSaverOn] = useDataSaver();
  const dataSaverRef = useRef(dataSaver);
  dataSaverRef.current = dataSaver;
  // Volume boost (owner, 2026-11-20: "like the CinemaOS server"): 1 = normal, up to 3.
  // Kept between films; applied through Sahrae's player or, in the apps, inside any server's.
  const [boost, setBoostState] = useState<number>(() => { try { const n = Number(localStorage.getItem('sahrae.player.boost.v1')); return n >= 1 && n <= 3 ? n : 1; } catch { return 1; } });
  const [boostOk, setBoostOk] = useState<boolean | null>(null);
  const [showBoost, setShowBoost] = useState(false);
  // A panel on the player bar closed by Back: the remote goes back to the button that opened it.
  const backToBar = (bar: string) => requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-bar="${bar}"]`)?.focus();
  });
  // Picture sharpening, TV only (services/sharpen). Sharp by default on a TV; one step
  // down, remembered, when this box drops frames with it.
  const [sharp, setSharpState] = useState<SharpLevel>(() => readSharp(isTelevision()));
  const [sharpNote, setSharpNote] = useState<SharpWhy | null>(null);
  const setSharp = (l: SharpLevel) => { setSharpState(l); saveSharp(l); setSharpNote(null); };
  const slowStreamRef = useRef('');
  const onSharpState = (ok: boolean, why?: string, stream?: string) => {
    if (ok) { setSharpNote(null); return; }
    if (why === 'hd') { setSharpNote('hd'); return; }
    if (why === 'slow') {
      setSharpNote('slow');
      if (stream !== undefined && slowStreamRef.current === stream) return;
      slowStreamRef.current = stream ?? '';
      setSharpState((l) => { const n = stepDown(l); saveSharp(n); return n; });
    }
  };
  const setBoost = (g: number) => { setBoostState(g); try { localStorage.setItem('sahrae.player.boost.v1', String(g)); } catch { /* this film only */ } };
  // Subtitles on the website, where a server's own player cannot be reached (webSubs below).
  const [showWebSubs, setShowWebSubs] = useState(false);
  // The server this title (or series) is known to have in 4K (services/uhd.ts).
  const [uhdHere, setUhdHere] = useState<string | null>(null);
  // Films play at Best (the owner removed the choice, 2026-10-26); Data Saver still caps them.
  const [picture] = usePicture();
  // Data this viewing has used, measured by the Android app; null where it cannot be.
  // A server the viewer picked by hand is theirs; the crowd never overrides it.
  const manualPickRef = useRef(false);
  // When the server on screen was put there, to tell "left at once" from "watched, then changed".
  const serverSinceRef = useRef(0);
  const pickServer = (idx: number) => {
    manualPickRef.current = true;
    // Leaving a server soon after it loaded, with no sign it played, says it did not play here.
    const leaving = SERVERS[selectedServer]?.id;
    // A server that has played here before is not marked down for one quick change of mind.
    if (leaving && idx !== selectedServer && isPlaying && !playingTrailer && !heardRef.current && !workedHere(leaving)
      && serverSinceRef.current && Date.now() - serverSinceRef.current < QUICK_ABANDON_MS) markDown(leaving);
    setSelectedServer(idx);
  };

  // Full screen is the viewer's choice on a phone, a tablet and the website: the
  // player opens in the page and the full-screen button (or the server's own)
  // takes it there (owner, 2026-11-12, "I would manually have to put it in full
  // screen"). A TV still fills the screen by itself once the picture is up:
  // there is nothing else to look at, and the remote would otherwise have to
  // find the button first.
  const enterFullscreen = useCallback(() => {
    if (!isTelevision()) return;
    if (nativeShell) { setMaxed(true); return; }
    if (document.fullscreenElement) return; // already fullscreen — don't re-request
    playerContainerRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  // ── Full screen is the PLAYER's, never the provider's ────────────────────
  // A provider's own full-screen button used to put just its iframe over the
  // whole screen, hiding Sahrae's bar; some providers drop out of it on pause,
  // so the bar flickered in and out. In the Android app the shell declines the
  // provider's request and calls __sahraePlayerFullscreen instead, so every
  // route to full screen (theirs, ours, the automatic one) lands on the same
  // view: the provider's frame filling the screen above Sahrae's bar.
  const [maxed, setMaxed] = useState(false);
  const maxedRef = useRef(false);
  maxedRef.current = maxed;

  useEffect(() => {
    setIsSandboxed(window.self !== window.top);
  }, []);

  // Ad Shield redirect prevention for Movies and Series
  useEffect(() => {
    if (!isOpen || !isPlaying) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const msg = 'Ad Shield protected you from an external redirect attempt.';
      e.preventDefault();
      e.returnValue = msg;
      return msg;
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isOpen, isPlaying]);

  // The notice says only what really happened (QA, 2026-12-10): it used to show on every
  // click into the player, because clicking the provider's own Play button blurs the page.
  // Now it shows only when a popup was actually stopped (below), and hides on its own.
  const adNoticeTimer = useRef(0);
  useEffect(() => {
    if (!isOpen || !isPlaying) setShowAdNotice(false);
    return () => window.clearTimeout(adNoticeTimer.current);
  }, [isOpen, isPlaying]);

  // Catch popups opened by OUR OWN page while the player is up.
  //
  // Scope note, because the previous version of this was branded "Ad Shield" and
  // oversold: overriding window.open here only affects code running in THIS
  // document. An ad inside the embed calls the iframe's own window.open, which
  // this cannot see or touch — cross-origin, by design. The thing that actually
  // blocks those is the iframe `sandbox` attribute (see services/adShield.ts).
  useEffect(() => {
    if (!isOpen || !isPlaying) return;
    // Via suppressPopups rather than assigning window.open directly. The Android
    // shell locks that property non-writable, and a direct assignment therefore
    // THREW in strict mode — taking the whole app to the error screen on every
    // Play, in the APK only.
    return suppressPopups((args) => {
      console.warn('[Sahrae] Blocked a popup from the app document:', args);
      setShowAdNotice(true);
      window.clearTimeout(adNoticeTimer.current);
      adNoticeTimer.current = window.setTimeout(() => setShowAdNotice(false), 6000);
    });
  }, [isOpen, isPlaying]);

  useEffect(() => {
    setCurrentMediaId(mediaId);
    setCurrentMediaType(mediaType);
    setFailedServers([]);
  }, [mediaId, mediaType]);
  
  const { progress, saveProgress, savePosition, getProgress, removeProgress } = useWatchProgress();
  // Where this title was left: its server, and the second to start from for
  // the episode it was on (services/resume.ts). Set when the title opens.
  const [resumeAt, setResumeAt] = useState<{ s: number; e: number; at: number }>({ s: 1, e: 1, at: 0 });
  const [playbackOpen, setPlaybackOpen] = useState(false);
  const resumeServerRef = useRef(false);
  const lastPosRef = useRef<{ position: number; duration: number; server?: string; season: number; episode: number } | null>(null);
  const lastSavedRef = useRef(0);
  const { toggleMyList, isInMyList } = useMyList();
  const wakeLockRef = useRef<any>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  // Where the browser will not put the player full screen (an iPhone allows it
  // only for a bare <video>; an embedded preview may forbid it), the button used
  // to do nothing at all. It now falls back to filling the window, and the same
  // button, Esc or Back brings it out again.
  const toggleFullScreen = () => {
    if (nativeShell) { setMaxed((m) => !m); return; }
    const doc = document as any;
    const el = playerContainerRef.current as any;
    const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (fsEl || maxedRef.current) {
      if (fsEl) {
        const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
        try { exit?.call(document); } catch { /* noop */ }
      }
      setMaxed(false);
      return;
    }
    if (!el) return;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    const fallback = () => setMaxed(true);
    if (!req) { fallback(); return; }
    try {
      const p = req.call(el);
      if (p && p.then) p.then(lockLandscape, fallback);
      else lockLandscape();
    } catch { fallback(); }
  };

  // Tell the Android shell when the movie/series player is up, so it knows a
  // provider's full-screen request is to be taken over (trailers, Live TV and
  // Sports keep the WebView's own full screen).
  // Removed at a rights holder's request (Copyright & takedown): the page shows, the title does not play.
  const removedList = useRemoved();
  const removedNow = !!currentMediaId && !!currentMediaType && isRemoved(removedList, currentMediaType, Number(currentMediaId));
  const playerUp = isOpen && isPlaying && !playingTrailer;
  // The remote pointer over a server's own player (TV app): its quality,
  // volume and settings live in a frame the D-pad cannot enter.
  const [pointerOn, setPointerOn] = useState(false);
  const serverFrameRef = useRef<HTMLDivElement>(null);
  const pointerOffered = canTap() && isTelevision();
  useEffect(() => { if (!playerUp) setPointerOn(false); }, [playerUp]);
  // While the player is open, a TV does not paint the page behind it (index.css, html.player-open).
  useEffect(() => {
    document.documentElement.classList.toggle('player-open', isOpen);
    return () => document.documentElement.classList.remove('player-open');
  }, [isOpen]);
  // The page behind is skipped, not drawn, while the player is open (index.css); it keeps
  // its height, but should it not have been measured yet, its place is put back on close.
  useEffect(() => {
    if (!isOpen) return;
    const y = window.scrollY;
    return () => { requestAnimationFrame(() => { if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y); }); };
  }, [isOpen]);
  useEffect(() => {
    if (!nativeShell) return;
    fetch(`https://localhost/__player?open=${playerUp ? 1 : 0}`, { cache: 'no-store' }).catch(() => {});
    if (!playerUp) setMaxed(false);
  }, [playerUp]);

  // Turning a phone on its side fills the screen with the picture, and turning
  // it back restores the page, as every streaming app does. Only a turn this
  // player caused is undone: full screen chosen with the button stays.
  const rotatedInRef = useRef(false);
  useEffect(() => {
    if (!playerUp || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(pointer: coarse)').matches || isTelevision()) return;
    const mq = window.matchMedia('(orientation: landscape)');
    const onTurn = () => {
      if (mq.matches && !maxedRef.current && !document.fullscreenElement) {
        rotatedInRef.current = true;
        setMaxed(true);
      } else if (!mq.matches && rotatedInRef.current) {
        rotatedInRef.current = false;
        setMaxed(false);
      }
    };
    mq.addEventListener?.('change', onTurn);
    return () => mq.removeEventListener?.('change', onTurn);
  }, [playerUp]);

  // Esc leaves the full-window fallback in a browser (the real full screen
  // already answers to it).
  useEffect(() => {
    if (nativeShell || !maxed) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMaxed(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maxed]);

  // System bars hide with the full-screen player and come back with it.
  useEffect(() => {
    if (!nativeShell) return;
    fetch(`https://localhost/__immersive?on=${maxed ? 1 : 0}`, { cache: 'no-store' }).catch(() => {});
  }, [maxed]);

  useEffect(() => {
    const w = window as unknown as {
      __sahraePlayerFullscreen?: (on: boolean) => void;
      __sahraeExitPlayerFs?: () => boolean;
    };
    w.__sahraePlayerFullscreen = (on: boolean) => setMaxed(on);
    // Back leaves full screen before it leaves the player.
    w.__sahraeExitPlayerFs = () => {
      if (tvBackFirst()) return true;
      if (barHiddenRef.current) { setBarHidden(false); return true; }
      if (maxedRef.current) { setMaxed(false); return true; }
      return false;
    };
    return () => { delete w.__sahraePlayerFullscreen; delete w.__sahraeExitPlayerFs; };
  }, []);

  // In a browser a server's frame (or a bare <video>) can take full screen
  // itself, and then nothing of Sahrae's shows: not the bar, not Skip Intro
  // (owner, 2026-11-13). Hand it straight to the whole player. The press that
  // asked is still fresh, so the switch is tried in place first; failing that,
  // out and back in; failing that, the player fills the window.
  useEffect(() => {
    if (nativeShell || !playerUp) return;
    const onFs = () => {
      const el = document.fullscreenElement;
      const shell = playerContainerRef.current;
      if (!el || !shell || el === shell || !shell.contains(el)) return;
      shell.requestFullscreen()
        .catch(() => document.exitFullscreen().then(() => shell.requestFullscreen()))
        .catch(() => setMaxed(true));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [playerUp]);

  // ── In full screen the bar gets out of the way ──────────────────────────
  // It covered the bottom of the picture. Now, in full screen, the picture
  // takes the whole screen and the bar is an overlay at the TOP (the provider's
  // own controls live at the bottom): shown for a moment on entering, hidden
  // while the film plays, back whenever it is paused.
  const [docFs, setDocFs] = useState(false);
  useEffect(() => {
    const onFs = () => {
      const on = !!document.fullscreenElement && document.fullscreenElement === playerContainerRef.current;
      setDocFs(on);
      if (!on) { setBarHidden(false); unlockOrientation(); }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const fsActive = (maxed || docFs) && !playingTrailer;
  // Full screen is the player and nothing else: the page behind it cannot be
  // scrolled or dragged (index.css, html.player-maxed). In the Android app,
  // where "full screen" is the player filling the window, the page used to
  // scroll underneath it, unlike Live TV and Sports.
  useEffect(() => {
    document.documentElement.classList.toggle('player-maxed', fsActive);
    // Back to the top of the details page, so nothing of it is scrolled under the player.
    if (fsActive) { const c = document.getElementById('player-modal-container'); if (c) c.scrollTop = 0; }
    return () => document.documentElement.classList.remove('player-maxed');
  }, [fsActive]);

  /** true = paused, false = playing, null = this server does not say. */
  const [paused, setPaused] = useState<boolean | null>(null);
  useEffect(() => {
    setPaused(null);
    if (!playerUp) return;
    const onMsg = (e: MessageEvent) => {
      let d: unknown = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      const m = d as { type?: string; event?: string; data?: { event?: string } } | null;
      if (!m || m.type !== 'PLAYER_EVENT') return;
      if (!fromFrame(iframeRef.current?.contentWindow, e.source)) return;
      const ev = m.data?.event ?? m.event;
      if (ev === 'pause' || ev === 'ended') setPaused(true);
      else if (ev === 'play' || ev === 'playing' || ev === 'timeupdate') setPaused(false);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [playerUp, selectedServer, refreshKey]);

  // A short look at the bar when full screen starts, or when asked for.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekBar = useCallback((ms = 3000) => {
    setPeek(true);
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), ms);
  }, []);
  useEffect(() => { if (fsActive) peekBar(3000); }, [fsActive, peekBar]);
  useEffect(() => () => { if (peekTimer.current) clearTimeout(peekTimer.current); }, []);
  // The viewer can hide the bar altogether ("Hide"); a pause, Escape, Back,
  // or leaving full screen brings it back.
  const [barHidden, setBarHidden] = useState(false);
  const barHiddenRef = useRef(false);
  barHiddenRef.current = barHidden;
  useEffect(() => { if (paused === true) setBarHidden(false); }, [paused]);
  useEffect(() => { if (!playerUp) setBarHidden(false); }, [playerUp]);
  // A TV: Up at the top of the picture brings the servers, as on a live match.
  const strip = useTvServerStrip(isOpen && isPlaying && !playingTrailer && isTelevision(), serverFrameRef);
  // Sahrae's own subtitles for what is playing, for any server that offers none (apps).
  const imdb = details?.imdb_id || details?.external_ids?.imdb_id || null;
  const [ownSubs, setOwnSubs] = useState<SubFile[] | null>(null);
  // Which episode that answer is for: "none" and "not asked yet" must not be mixed up.
  const ownKey = `${imdb}:${selectedSeason}:${selectedEpisode}`;
  const [ownFor, setOwnFor] = useState('');
  const ownAsked = ownFor === ownKey;
  useEffect(() => {
    setOwnSubs(null);
    if (!isOpen || !isPlaying || !canFrameKick() || !currentMediaType) return;
    let live = true;
    setOwnFor('');
    const id = currentMediaId;
    // Anime is numbered and cut differently from copy to copy (services/animeSubs).
    (currentMediaType === 'tv' && id && isAnime(details)
      ? fetchAnimeSubs(imdb, details?.seasons || [], selectedSeason, selectedEpisode, () => fetchSeasonGroup(id), readTrackPrefs().subs)
      : fetchSubFiles(subsUrl(imdb, currentMediaType as 'movie' | 'tv', selectedSeason, selectedEpisode), readTrackPrefs().subs))
      .then((l) => { if (live) { setOwnSubs(l.length ? l : null); setOwnFor(ownKey); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, imdb, currentMediaType, selectedSeason, selectedEpisode]);
  const frameChoices = useFrameChoices(() => serverFrameRef.current?.querySelector('iframe'),
    isOpen && isPlaying && !playingTrailer ? `${selectedServer}-${selectedSeason}-${selectedEpisode}-${refreshKey}` : null, ownSubs);
  const barVisible = !barHidden && !strip.open && (!fsActive || peek || paused === true || showAudioMenu || showChoices || showLangs || showBoost || showWebSubs);
  const showBar = () => { setBarHidden(false); peekBar(5000); };
  // As on Netflix, in full screen the controls go after a moment with nothing done,
  // and any touch, mouse movement or key brings them back (owner, 2026-11-21: "the
  // buttons don't disappear in full screen"). A touch on a server's picture is in
  // its own document and never reaches this page: in the apps frame-options.js
  // passes it up ('frame-touch'); on the website the top edge and the small
  // button bring them back.
  useEffect(() => {
    if (!fsActive || !playerUp) return;
    const wake = () => peekBar(BAR_IDLE_MS);
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { sahrae?: unknown } | null;
      if (d && typeof d === 'object' && d.sahrae === 'frame-touch' && fromFrame(iframeRef.current?.contentWindow, e.source)) wake();
    };
    const opts = { capture: true, passive: true } as const;
    window.addEventListener('keydown', wake, true);
    window.addEventListener('pointermove', wake, opts);
    window.addEventListener('pointerdown', wake, opts);
    window.addEventListener('wheel', wake, opts);
    window.addEventListener('message', onMsg);
    return () => {
      window.removeEventListener('keydown', wake, true);
      window.removeEventListener('pointermove', wake, opts);
      window.removeEventListener('pointerdown', wake, opts);
      window.removeEventListener('wheel', wake, opts);
      window.removeEventListener('message', onMsg);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fsActive, playerUp, peekBar]);
  // The bar has gone: the remote goes back to the picture, or OK would press a
  // button nobody can see (Sports does the same).
  useEffect(() => {
    if (barVisible || !fsActive || !isOpen || !isTelevision()) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active.closest('[data-tv-strip], [data-tv-noring], [data-tv-priority]') || !active.closest('[data-tv-layer]')) return;
    const picture = active.closest('[data-tv-layer]')!.querySelector<HTMLElement>('[data-tv-noring][data-tv-focusable]');
    if (picture) tvFocus(picture);
  }, [barVisible, fsActive, isOpen]);

  // When a movie/show starts playing, silence music & radio (claim the speaker).
  useEffect(() => {
    if (isOpen && isPlaying) {
      window.dispatchEvent(new CustomEvent('sahrae:audioclaim', { detail: 'video' }));
    }
  }, [isOpen, isPlaying]);

  // Prevent screen from sleeping while video is active
  useEffect(() => {
    const acquireWakeLock = async () => {
      if ('wakeLock' in navigator && isOpen && isPlaying) {
        try {
          wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
        } catch (err) {
          console.log('Wake Lock permission denied or not supported');
        }
      }
    };

    const releaseWakeLock = () => {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') acquireWakeLock();
    };

    if (isOpen && isPlaying) {
      acquireWakeLock();
      document.addEventListener('visibilitychange', handleVisibilityChange);
    } else {
      releaseWakeLock();
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseWakeLock();
    };
  }, [isOpen, isPlaying]);

  // Streaming servers: the pool in src/data/servers.json, in the owner's order
  // (VidLink Pro first), leaving out any that are down or failing for viewers
  // (services/serverPool.ts). The published copy of that file is updated by a
  // daily check, so the list keeps itself current.
  // VidVault is the download source only, never a stream server.
  //
  // The list is fixed for as long as one title is open: a ranking that changed
  // mid-film would move every index and switch the player under the viewer.
  const brand = 'FBBF24';
  const livePool = useServerPool(currentMediaType === 'tv' ? 'tv' : 'movie');
  const poolKey = `${isOpen}|${currentMediaId}|${currentMediaType}`;
  const poolSnap = useRef<{ key: string; list: PoolServer[] }>({ key: '', list: livePool });
  // In Sahrae's own player every server plays without its adverts, so the
  // clearest picture (highest bitrate, measured) goes first.
  // The owner's leads keep their places ahead of that (serverPoolRank.OWNER_LEADS).
  if (poolSnap.current.key !== poolKey) {
    const leads = leadCount(livePool);
    poolSnap.current = { key: poolKey, list: nativeShell && canPlayClean() && isCleanOn() ? [...livePool.slice(0, leads), ...cleanFirst(livePool.slice(leads))] : livePool };
  }
  // Every server in the pool is offered (the owner's list stays whole). With
  // Ad Shield on (web), the servers that play inside it come first; the ones
  // that refuse it follow and load without it (playerSandbox), with a note
  // saying so under the player.
  const refuses = (p: PoolServer) => shieldAppliesHere() && shieldOn && refusesSandbox(p.movie.replace('{id}', '1'));
  const shown = poolSnap.current.list
    // Some servers' own pages are not fit to show on the web; the app hides the page.
    .filter((p) => nativeShell || p.web !== false);
  const leadsShown = leadCount(shown);
  const shielded = shown
    .map((p, i) => ({ p, i }))
    // The owner's leads (OWNER_LEADS) keep their places even where they refuse the shield.
    .sort((a, b) => {
      const la = a.i < leadsShown, lb = b.i < leadsShown;
      if (la || lb) return la && lb ? a.i - b.i : la ? -1 : 1;
      return Number(refuses(a.p)) - Number(refuses(b.p)) || a.i - b.i;
    })
    .map((x) => x.p);
  const SERVERS = (shielded.length ? shielded : poolSnap.current.list).map((p) => ({
    id: p.id,
    name: poolLabel(p),
    getUrl: (type: string, id: number, s: number, e: number) => fillTemplate(type === 'movie' ? p.movie : p.tv, id, s, e, brand),
    type: 'iframe',
    // Measured serving 4K (servers.json visual.maxHeight): the one a 4K check opens.
    uhd: (p.visual?.maxHeight || 0) >= 2160,
  }));

  useEffect(() => { failedServersRef.current = failedServers; }, [failedServers]);

  // ── Sahrae's own player (Android app) ────────────────────────────────────
  // The server's page runs out of sight and hands over its stream, which plays
  // here without the page's adverts and on its sharpest rendition. 'resolving'
  // while the page is asked, 'ready' with the stream, 'failed' (or 'off') and
  // the provider's own player shows as before.
  const [cleanOn, setCleanOnState] = useState<boolean>(() => isCleanOn());
  const [clean, setClean] = useState<{ state: 'off' | 'resolving' | 'ready' | 'failed'; url?: string; why?: string }>({ state: 'off' });
  const animeEnglish = isAnime(details) && subsWanted(readTrackPrefs(), details?.original_language, null) === 'english';
  // VidFast's page also has the Japanese lines, timed to its video, which the English is lined
  // up against there (frame-options.js, `lay`): anime with English plays on its page.
  const subsFirst = animeEnglish && SERVERS[selectedServer]?.id === ANIME_SUB_SERVERS[0] ? 'none' : !animeEnglish || (ownSubs || []).some((f) => f.label === 'English') ? 'ok' : ownAsked ? 'none' : 'asking';
  const cleanServer = SERVERS[selectedServer];
  const cleanSrc = cleanServer && currentMediaType && currentMediaId
    ? cleanServer.getUrl(currentMediaType, currentMediaId, selectedSeason, selectedEpisode) : '';
  useEffect(() => {
    if (!nativeShell || !canPlayClean() || !cleanOn || !isOpen || !isPlaying || playingTrailer || !cleanSrc || removedNow) { setClean({ state: 'off' }); return; }
    let live = true;
    // The stream comes without the page's subtitles. Anime Sahrae has no English file for plays
    // on the server's own page, which may have them (Black Clover from 1x103, 2026-12-29).
    if (subsFirst === 'none') { setClean({ state: 'failed', why: 'subtitles are on the server\'s page' }); return; }
    setClean({ state: 'resolving' });
    if (subsFirst === 'asking') return;
    resolveFilmStream(cleanSrc).then((r) => {
      if (!live) return;
      // Logged so a test run on a device can read why a server fell back.
      console.info('[sahrae-player]', JSON.stringify({ server: cleanServer?.id, ms: r.ms, ok: !!r.m3u8, why: r.why }));
      setClean(r.m3u8 ? { state: 'ready', url: relayUrl(r.m3u8, r.referer) } : { state: 'failed', why: r.why });
    });
    return () => { live = false; };
  }, [cleanSrc, cleanOn, isOpen, isPlaying, playingTrailer, refreshKey, removedNow, subsFirst]);

  // Move on from a server that never started, so the viewer does not have to
  // diagnose it. The failed one is skipped for this title and remembered, and
  // when every server has been tried the manual Reload / Next buttons appear.
  const autoSwitch = () => {
    const ids = SERVERS.map((sv) => sv.id);
    const current = ids[selectedServer];
    if (!current) return;
    markDown(current);
    // Only the APK sees a silent player's stream, so only it can tell "did not
    // play" from "waiting for a tap". Elsewhere a failure is not reported.
    const canSee = (window as unknown as { __sahraeCaps?: { streams?: boolean } }).__sahraeCaps?.streams === true;
    if (canSee && currentMediaType && currentMediaId) reportPlay(titleKey(currentMediaType, currentMediaId, selectedSeason, selectedEpisode), current, false);
    const failed = new Set([...failedServersRef.current, current]);
    failedServersRef.current = [...failed];
    setFailedServers([...failed]);
    const next = nextServerRanked(ids, selectedServer, failed, crowdRef.current.choice, crowdRef.current.rows, provenHere(ids));
    if (next === null) { setSlowLoad(true); return; }
    setSwitchNotice({ from: SERVERS[selectedServer].name, to: SERVERS[next].name });
    setSelectedServer(next);
  };

  // Watching on a server for a while, without leaving it, says it plays here:
  // the one sign a website has for players that never report themselves.
  useEffect(() => {
    serverSinceRef.current = 0;
    if (!isOpen || !isPlaying || playingTrailer || !videoLoaded) return;
    const id = SERVERS[selectedServer]?.id;
    if (!id) return;
    serverSinceRef.current = Date.now();
    let watched = 0;
    const tick = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      watched += 5000;
      if (watched >= DWELL_MS) { window.clearInterval(tick); if (!heardRef.current) markWorking(id); }
    }, 5000);
    return () => window.clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, playingTrailer, videoLoaded, selectedServer, refreshKey, currentMediaId, selectedSeason, selectedEpisode]);

  useEffect(() => {
    if (!switchNotice) return;
    const t = setTimeout(() => setSwitchNotice(null), 6000);
    return () => clearTimeout(t);
  }, [switchNotice]);

  // Move on from a server that never shows it has the film. Proof is a real
  // media event from the player or, in the APK, the player fetching its video
  // stream (seen natively, so it covers players that never post a message, and
  // ready-but-paused ones). Chatter is not proof: a refusing VidFast and Videasy
  // both kept posting MEDIA_DATA. Without proof after NO_START_LIMIT_MS the
  // viewer gets a countdown they can stop, because some players wait for a tap
  // on their own play button and are working fine.
  useEffect(() => {
    if (!isOpen || !isPlaying || playingTrailer) return;
    // The hidden page is still being asked for its stream: nothing to judge yet.
    if (clean.state === 'resolving') return;
    const id = SERVERS[selectedServer]?.id;
    // Only a native shell that reports the player's stream fetches can see a
    // silent player working (it sets window.__sahraeCaps.streams). Without that,
    // as in the PWA and the June 7 shell, a viewer who taps the player is trusted.
    const canSeeStreams = (window as unknown as { __sahraeCaps?: { streams?: boolean } }).__sahraeCaps?.streams === true;
    heardRef.current = false;
    engagedRef.current = false;
    setCountdown(null);
    const stopCountdown = () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
      setCountdown(null);
    };
    const clearTimers = () => {
      if (noStartTimerRef.current) clearTimeout(noStartTimerRef.current);
      noStartTimerRef.current = null;
      stopCountdown();
    };
    const armedAt = Date.now();
    const proven = (spoke = false) => {
      // Stragglers from the previous server (a last event or stream request in
      // flight as it was torn down) must not count for this one. No real player
      // loads its page and starts playing within this window.
      if (heardRef.current || Date.now() - armedAt < 1500) return;
      heardRef.current = true;
      clearTimers();
      if (id) markWorking(id, Date.now(), spoke);
      if (id && currentMediaType && currentMediaId) reportPlay(titleKey(currentMediaType, currentMediaId, selectedSeason, selectedEpisode), id, true);
    };
    const fromPlayer = (src: MessageEventSource | null) => {
      const root = iframeRef.current?.contentWindow;
      if (!root || !src) return false;
      const within = (w: Window, depth: number): boolean => {
        if (w === src) return true;
        if (depth >= 3) return false;
        try {
          for (let k = 0; k < w.frames.length; k++) if (within(w.frames[k] as Window, depth + 1)) return true;
        } catch { /* a frame that is going away */ }
        return false;
      };
      return within(root, 0);
    };
    const onMessage = (e: MessageEvent) => { if (fromPlayer(e.source) && isPlaybackEvidence(e.data)) proven(true); };
    const onStream = () => proven();
    const onNoStart = () => {
      if (heardRef.current) return;
      // The web cannot see a silent player's stream, so once the viewer has
      // tapped into the player they are trusted to judge it themselves.
      if (!canSeeStreams && engagedRef.current) return;
      const ids = SERVERS.map((sv) => sv.id);
      const next = nextServerRanked(ids, selectedServer, new Set([...failedServersRef.current, ids[selectedServer]]), crowdRef.current.choice, crowdRef.current.rows, provenHere(ids));
      if (next === null) return;
      // Take focus back, so a later tap inside the player registers as a tap.
      try { iframeRef.current?.blur(); window.focus(); } catch { /* noop */ }
      // On the website most players never report their playback, so silence
      // proves nothing: a film playing on VidSrc.to or 2Embed was being
      // switched away after 25 s (2026-11-13). Unless this player has reported
      // itself here before, only ask.
      if (!canSeeStreams && id && !speaks(id)) {
        setCountdown({ from: SERVERS[selectedServer].name, to: SERVERS[next].name, left: null });
        return;
      }
      let left = COUNTDOWN_S;
      setCountdown({ from: SERVERS[selectedServer].name, to: SERVERS[next].name, left });
      countdownTimerRef.current = setInterval(() => {
        left -= 1;
        if (left <= 0) { clearTimers(); autoSwitch(); }
        else setCountdown((c) => (c ? { ...c, left } : c));
      }, 1000);
    };
    const arm = () => {
      if (noStartTimerRef.current) clearTimeout(noStartTimerRef.current);
      // When others watched this title on another server, there is a known
      // way out, so a silent player gets less time before it is offered.
      const choice = crowdRef.current.choice;
      const provenElsewhere = [...choice.good].some((g) => g !== id);
      const limit = provenElsewhere && !choice.good.has(id || '') ? PROVEN_ALTERNATIVE_LIMIT_MS : NO_START_LIMIT_MS;
      noStartTimerRef.current = setTimeout(onNoStart, limit);
    };
    keepTryingRef.current = () => {
      engagedRef.current = true;
      stopCountdown();
      arm();
    };
    // A tap inside the player moves focus into its iframe, which the page sees
    // as its own window losing focus.
    const onBlur = () => setTimeout(() => {
      if (!heardRef.current && document.activeElement === iframeRef.current) keepTryingRef.current();
    }, 0);
    window.addEventListener('message', onMessage);
    window.addEventListener('sahrae:embed-media', onStream);
    window.addEventListener('blur', onBlur);
    arm();
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('sahrae:embed-media', onStream);
      window.removeEventListener('blur', onBlur);
      clearTimers();
    };
  }, [isOpen, isPlaying, playingTrailer, selectedServer, selectedSeason, selectedEpisode, refreshKey, currentMediaId, clean.state]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Already used by the remote's navigation (the TV controls or the server strip going away).
        if (e.defaultPrevented) return;
        if (trailerOnRef.current) { setPlayingTrailer(null); return; }
        if (barHiddenRef.current) { setBarHidden(false); return; }
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
      setIsPlaying(!startInInfo && !playTrailer); 
      setPlayingTrailer(null);
      // Reopen on the server it was playing on, if it is still offered; else the usual pick.
      const ids = SERVERS.map((sv) => sv.id);
      // A series opened from a poster (no episode asked for) starts where the viewer stopped
      // (QA, 2026-12-10: it offered S1 E1, and playing it wrote over S2 E3 in Continue Watching).
      const saved = currentMediaId ? getProgress(currentMediaId) : undefined;
      const fromSaved = currentMediaType === 'tv' && !initialSeason && !initialEpisode && !!saved?.season;
      const startS = fromSaved ? saved!.season! : initialSeason || 1;
      const startE = fromSaved ? saved!.episode || 1 : initialEpisode || 1;
      const back = resumePoint(saved, startS, startE);
      const savedIdx = back.server ? ids.indexOf(back.server) : -1;
      resumeServerRef.current = savedIdx >= 0;
      // Known here to have this title in 4K: start there (owner, 2026-11-20), unless on Data Saver.
      const uhdKnown = currentMediaId && currentMediaType && savedIdx < 0 && !dataSaverRef.current
        ? localUhd(uhdKeys(currentMediaType as 'movie' | 'tv', currentMediaId, titleKey(currentMediaType, currentMediaId, startS, startE)), ids) : null;
      setSelectedServer(savedIdx >= 0 ? savedIdx : uhdKnown ? ids.indexOf(uhdKnown) : startServer(ids));
      setResumeAt({ s: startS, e: startE, at: back.at });
      lastPosRef.current = null;
      setSelectedSeason(startS);
      setBrowseSeason(startS);
      setSelectedEpisode(startE);
      setRating(null);
      if (currentMediaId && currentMediaType) {
        fetchMediaDetails(currentMediaId, currentMediaType).then(data => {
          setDetails(data);
          
          if (playTrailer && data.videos && data.videos.results) {
            const t = data.videos.results.find((v: any) => v.site === 'YouTube' && v.type === 'Trailer' && v.iso_639_1 === 'en') 
                   || data.videos.results.find((v: any) => v.site === 'YouTube' && v.type === 'Trailer');
            if (t) setPlayingTrailer(t.key);
          }
          
          // Not out yet: stays on its page, and is not put in Continue Watching (QA).
          if (!startInInfo && !playTrailer && !comingOn(data)) {
            saveProgress(currentMediaId, currentMediaType, data, initialSeason || 1, initialEpisode || 1);
          }
        }).catch(console.error);
        
        fetchSimilar(currentMediaId, currentMediaType).then(data => {
          setSimilar(data);
        }).catch(console.error);
      }
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
      setDetails(null);
      setPlayingTrailer(null);
    };
  }, [isOpen, onClose, currentMediaId, currentMediaType, startInInfo, initialSeason, initialEpisode, playTrailer]);

  // Update progress when season/episode changes or when switching from info to player
  useEffect(() => {
    if (isOpen && isPlaying && details && currentMediaId && currentMediaType) {
      saveProgress(currentMediaId, currentMediaType, details, selectedSeason, selectedEpisode);
    }
  }, [selectedSeason, selectedEpisode, isPlaying, isOpen, details, currentMediaId, currentMediaType]);

  // What other viewers saw play for this title. When it arrives in the first
  // seconds, before this server has proven itself and unless the viewer chose
  // it, open on the server that played it for them instead.
  useEffect(() => {
    if (!isOpen || !currentMediaId || !currentMediaType) return;
    const key = titleKey(currentMediaType, currentMediaId, selectedSeason, selectedEpisode);
    const startedAt = Date.now();
    let live = true;
    manualPickRef.current = false;
    crowdRef.current = { choice: NO_CROWD, rows: [] };
    setCrowd(NO_CROWD);
    setUhdHere(null);
    Promise.all([fetchProof(key), currentMediaType === 'tv' ? fetchProof(seriesKey(currentMediaId)) : Promise.resolve([] as ProofRow[])]).then(([rows, seriesRows]) => {
      if (!live) return;
      const ids = SERVERS.map((sv) => sv.id);
      const choice = crowdChoice(ids, rows);
      crowdRef.current = { choice, rows };
      setCrowd(choice);
      // 4K: what this device saw, else what other viewers' players reported (marker rows).
      const uhd = localUhd(uhdKeys(currentMediaType as 'movie' | 'tv', currentMediaId, key), ids) || crowdUhd([...rows, ...seriesRows], ids)[0] || null;
      setUhdHere(uhd);
      // The viewer's own server for this title (where they left it) is kept too.
      if (manualPickRef.current || resumeServerRef.current || heardRef.current || animeLeadRef.current === currentMediaId || Date.now() - startedAt > CROWD_FOLLOW_MS) return;
      setSelectedServer((cur) => {
        // The server that has it in 4K starts it (owner, 2026-11-20), unless it failed here or on Data Saver.
        if (uhd && !dataSaverRef.current && !failedServersRef.current.includes(uhd)) return ids.indexOf(uhd);
        if (choice.best !== null && !failedServersRef.current.includes(ids[choice.best])) return choice.best;
        if (choice.bad.has(ids[cur])) return nextServerRanked(ids, cur, new Set(failedServersRef.current), choice, rows, provenHere(ids)) ?? cur;
        return cur;
      });
    });
    return () => { live = false; };
    // SERVERS is rebuilt every render but its ids are fixed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentMediaId, currentMediaType, selectedSeason, selectedEpisode]);

  // Tell a paired phone what is on screen, and let it switch the server.
  useEffect(() => {
    if (!isOpen || !details || !currentMediaId || !currentMediaType) { reportScreen({ view: 'browse' }); return; }
    reportScreen({
      title: details.title || details.name, type: currentMediaType, id: currentMediaId,
      ...(currentMediaType === 'tv' ? { s: selectedSeason, e: selectedEpisode } : {}),
      servers: SERVERS.map((sv) => sv.name), server: selectedServer, view: isPlaying ? 'playing' : 'details',
    });
    // SERVERS is fixed while a title is open (poolSnap).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, details, currentMediaId, currentMediaType, selectedSeason, selectedEpisode, selectedServer, isPlaying]);
  useEffect(() => {
    const onServer = (e: Event) => {
      const idx = (e as CustomEvent<number>).detail;
      if (isOpen && typeof idx === 'number' && idx >= 0 && idx < SERVERS.length) { pickServer(idx); setIsPlaying(true); }
    };
    window.addEventListener('sahrae:remote-server', onServer);
    return () => window.removeEventListener('sahrae:remote-server', onServer);
  });

  // Watch together: say what is playing, and take the host's server when a guest.
  useEffect(() => {
    if (!isOpen || !isPlaying || playingTrailer || !details || !currentMediaId || !currentMediaType) { reportRoomNow(null); return; }
    reportRoomNow({
      type: currentMediaType, id: currentMediaId, title: details.title || details.name || '',
      server: SERVERS[selectedServer]?.id || '',
      ...(currentMediaType === 'tv' ? { s: selectedSeason, e: selectedEpisode } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, playingTrailer, details, currentMediaId, currentMediaType, selectedServer, selectedSeason, selectedEpisode]);
  useEffect(() => {
    const onRoomServer = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const idx = SERVERS.findIndex((sv) => sv.id === id);
      if (isOpen && idx >= 0 && idx !== selectedServer) pickServer(idx);
    };
    window.addEventListener('sahrae:room-server', onRoomServer);
    return () => window.removeEventListener('sahrae:room-server', onRoomServer);
  });

  // A new server or episode has a new menu of qualities: have the Android app
  // apply the picture setting to it.
  useEffect(() => {
    if (isOpen && isPlaying && !playingTrailer) announcePlayerSource();
  }, [isOpen, isPlaying, playingTrailer, selectedServer, selectedSeason, selectedEpisode, refreshKey, currentMediaId]);

  // Which episodes of this season played for someone in the last two days.
  useEffect(() => {
    if (!isOpen || currentMediaType !== 'tv' || !currentMediaId) { setSeasonPlayable(new Set()); return; }
    let live = true;
    fetchSeasonPlayable(currentMediaId, browseSeason).then((p) => { if (live) setSeasonPlayable(p); });
    return () => { live = false; };
  }, [isOpen, currentMediaType, currentMediaId, browseSeason]);

  // Open the connection to the likely fallback early, so a switch answers fast.
  useEffect(() => {
    if (!isOpen || !isPlaying || !currentMediaId || !currentMediaType) return;
    const ids = SERVERS.map((sv) => sv.id);
    const next = nextServerRanked(ids, selectedServer, new Set(failedServers), crowd, crowdRef.current.rows, provenHere(ids));
    if (next !== null) warmUp(SERVERS[next].getUrl(currentMediaType, currentMediaId, selectedSeason, selectedEpisode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, selectedServer, crowd, currentMediaId, currentMediaType, selectedSeason, selectedEpisode]);

  // Fetch season details when season changes
  useEffect(() => {
    if (isOpen && currentMediaType === 'tv' && currentMediaId) {
      setSeasonDetails(null);
      let live = true;
      fetchSeasonDetails(currentMediaId, browseSeason)
        .then(data => {
          if (!live) return;
          if (data && data.episodes) {
            setSeasonDetails(data);
          } else {
            setSeasonDetails({ episodes: [], ...data });
          }
        })
        .catch(console.error);
      return () => { live = false; };
    }
  }, [isOpen, currentMediaType, currentMediaId, browseSeason]);
  // The playing season's own episodes (names for "Next" and the title line), kept apart
  // from the list being browsed.
  const [playingSeasonDetails, setPlayingSeasonDetails] = useState<SeasonDetails | null>(null);
  useEffect(() => {
    if (!isOpen || currentMediaType !== 'tv' || !currentMediaId) return;
    if (browseSeason === selectedSeason && seasonDetails) { setPlayingSeasonDetails(seasonDetails); return; }
    if (playingSeasonDetails?.season_number === selectedSeason) return;
    let live = true;
    fetchSeasonDetails(currentMediaId, selectedSeason).then((d) => { if (live && d) setPlayingSeasonDetails(d); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentMediaType, currentMediaId, selectedSeason, browseSeason, seasonDetails]);

  /** A season that has started airing (a next season announced for next year is not "next"). */
  const seasonOut = (sn: { air_date?: string | null; episode_count?: number }) =>
    (sn.episode_count || 0) > 0 && (!sn.air_date || sn.air_date <= new Date().toISOString().slice(0, 10));
  const handleSkipEpisode = (direction: 'next' | 'prev') => {
    if (currentMediaType === 'tv' && details?.seasons) {
      const currentSeasonData = details.seasons.find(s => s.season_number === selectedSeason);
      if (direction === 'next') {
        if (currentSeasonData && selectedEpisode < currentSeasonData.episode_count) {
          setSelectedEpisode(prev => prev + 1);
        } else {
          const nextSeasonData = details.seasons.find(s => s.season_number === selectedSeason + 1);
          if (nextSeasonData && seasonOut(nextSeasonData)) {
            setSelectedSeason(selectedSeason + 1);
            setSelectedEpisode(1);
          }
        }
      } else {
        if (selectedEpisode > 1) {
          setSelectedEpisode(prev => prev - 1);
        } else if (selectedSeason > 1) {
          const prevSeasonData = details.seasons.find(s => s.season_number === selectedSeason - 1);
          if (prevSeasonData) {
            setSelectedSeason(selectedSeason - 1);
            setSelectedEpisode(prevSeasonData.episode_count);
          }
        }
      }
      setRefreshKey(prev => prev + 1);
    }
  };

  const hasNextEpisode = () => {
    if (currentMediaType !== 'tv' || !details?.seasons) return false;
    const currentSeasonData = details.seasons.find(s => s.season_number === selectedSeason);
    if (!currentSeasonData) return false;
    
    if (selectedEpisode < currentSeasonData.episode_count) return true;
    const nx = details.seasons.find(s => s.season_number === selectedSeason + 1);
    return !!nx && seasonOut(nx);
  };

  // Season 0 is Specials, not the season before season 1 (QA: Previous from S1 E1 went there).
  const hasPrevEpisode = () => {
    if (currentMediaType !== 'tv' || !details?.seasons) return false;
    if (selectedEpisode > 1) return true;
    return selectedSeason > 1 && !!details.seasons.find(s => s.season_number === selectedSeason - 1);
  };

  const stopUpNext = () => {
    if (upNextTimerRef.current) clearInterval(upNextTimerRef.current);
    upNextTimerRef.current = null;
    setUpNext(null);
  };
  const playNextNow = () => { stopUpNext(); handleSkipEpisode('next'); };

  // When an episode ends, the next one starts by itself after UP_NEXT_S
  // seconds, unless the viewer cancels. "Ended" is the player saying so, or its
  // clock reaching the last second (some players never say). A press of the
  // player's own Next button skips the wait. Only players that report their
  // clock can be followed: VidLink and VidZee do (measured 2026-10-21); VidRock
  // reports nothing, so there the episode simply stops.
  useEffect(() => {
    endHandledRef.current = false;
    stopUpNext();
    if (!isOpen || !isPlaying || playingTrailer || currentMediaType !== 'tv') return;
    const onMessage = (e: MessageEvent, trusted = false) => {
      if (!trusted && !fromFrame(iframeRef.current?.contentWindow, e.source)) return;
      let d: unknown = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      const m = d as { type?: string; data?: { event?: string; currentTime?: number; duration?: number } } | null;
      if (!m || m.type !== 'PLAYER_EVENT' || !m.data) return;
      const { event, currentTime = 0, duration = 0 } = m.data;
      if (event === 'next_episode') { if (hasNextEpisode()) playNextNow(); return; }
      const atEnd = event === 'ended' || (event === 'timeupdate' && duration > 60 && currentTime >= duration - 1.5);
      if (!atEnd || endHandledRef.current || !hasNextEpisode()) return;
      endHandledRef.current = true;
      let left = UP_NEXT_S;
      setUpNext(left);
      upNextTimerRef.current = setInterval(() => {
        left -= 1;
        if (left <= 0) playNextNow();
        else setUpNext(left);
      }, 1000);
    };
    // Sahrae's own player says "ended" directly.
    const onCleanEnd = () => onMessage({ data: { type: 'PLAYER_EVENT', data: { event: 'ended' } } } as MessageEvent, true);
    const onMsg = (e: MessageEvent) => onMessage(e);
    window.addEventListener('message', onMsg);
    window.addEventListener(CLEAN_ENDED, onCleanEnd);
    return () => { window.removeEventListener('message', onMsg); window.removeEventListener(CLEAN_ENDED, onCleanEnd); stopUpNext(); };
    // hasNextEpisode and handleSkipEpisode read details and the episode, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, playingTrailer, currentMediaType, details, selectedSeason, selectedEpisode, selectedServer, refreshKey]);

  // Loading indicator + slow-load recovery. We can't read inside the cross-origin
  // embed, so progress is a smooth simulation that completes when the iframe fires
  // `load`; after ~12s with no load we surface Reload / Next-server. That's the
  // in-app fix for the transient "no content available" — a reload usually clears
  // it, so users don't have to close and reopen the whole app.
  useEffect(() => {
    if (!isPlaying) { setVideoLoaded(false); setLoadPct(0); setSlowLoad(false); return; }
    if (clean.state === 'ready') { setVideoLoaded(true); setLoadPct(100); setSlowLoad(false); return; }
    setVideoLoaded(false); setLoadPct(8); setSlowLoad(false);
    if (clean.state === 'resolving') {
      // The ring fills while the stream is fetched; the resolver's own limit stops it.
      if (loadTimerRef.current) clearInterval(loadTimerRef.current);
      loadTimerRef.current = setInterval(() => { setLoadPct(p => (p >= 92 ? p : p + Math.max(0.4, (92 - p) * 0.03))); }, 250);
      return () => { if (loadTimerRef.current) clearInterval(loadTimerRef.current); };
    }
    if (loadTimerRef.current) clearInterval(loadTimerRef.current);
    if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
    loadTimerRef.current = setInterval(() => { setLoadPct(p => (p >= 92 ? p : p + Math.max(0.7, (92 - p) * 0.05))); }, 250);
    // First: silently remount once (the embed 'load' fires fast on any reachable
    // provider, so no load in 20 s = a real failure — a remount usually fixes it,
    // like closing/reopening the app). If it STILL fails, show manual recovery.
    slowTimerRef.current = setTimeout(() => {
      if (!autoRetriedRef.current) { autoRetriedRef.current = true; setRefreshKey(k => k + 1); }
      else { autoSwitch(); }
    }, SERVER_LOAD_MS);
    return () => { if (loadTimerRef.current) clearInterval(loadTimerRef.current); if (slowTimerRef.current) clearTimeout(slowTimerRef.current); };
  }, [isPlaying, selectedServer, selectedSeason, selectedEpisode, refreshKey, clean.state]);

  // Reset the one-shot auto-retry when the content or server actually changes.
  useEffect(() => { autoRetriedRef.current = false; }, [isPlaying, selectedServer, selectedSeason, selectedEpisode]);

  // Curated audio-enhancement presets for the player (map to the global native EQ).
  const AUDIO_PRESETS: { key: string; label: string }[] = [
    { key: 'Off', label: 'Off' },
    { key: 'Cinema', label: 'Cinema · Spatial' },
    { key: 'Premium', label: 'Premium' },
    { key: 'Bass Boost', label: 'Bass Boost' },
    { key: 'Vocal', label: 'Dialogue Clarity' },
  ];
  const applyAudioPreset = (name: string) => {
    // The listener's volume boost is theirs and stays; the rest is the preset's.
    if (name === 'Off') saveEq({ ...loadEq(), on: false, bands: [0, 0, 0, 0, 0], bass: 0, spatial: 0, loud: 0, treble: 0, preset: 'Off' });
    else saveEq({ ...withPreset(loadEq(), name), ...(PRESET_EXTRAS[name] ? {} : { bass: 0, spatial: 0, loud: 0, treble: 0 }) });
    setEqPreset(name);
    setShowAudioMenu(false);
  };
  const audioOn = eqPreset !== 'Off' && eqPreset !== 'Flat';

  // ── Where you left it ───────────────────────────────────────────────────
  // The second to start from: only for the episode the title was left on.
  const startAtNow = resumeAt.at && (currentMediaType === 'movie' || (resumeAt.s === selectedSeason && resumeAt.e === selectedEpisode)) ? resumeAt.at : 0;

  // The same second, for a server's player to be moved to if it did not open there (apps).
  const startAtRef = useRef(0);
  const startTriesRef = useRef(0);
  const startSetRef = useRef(0);
  useEffect(() => { startAtRef.current = startAtNow; startTriesRef.current = 0; startSetRef.current = 0; }, [startAtNow, selectedServer, refreshKey, isPlaying]);

  // The clock, as the player reports it: kept in memory as it ticks, written
  // to Continue watching every 30 s and whenever it pauses or closes.
  const notePosition = (position: number, duration: number, now = false) => {
    if (!(position > 0)) return;
    const at = { position, duration, server: SERVERS[selectedServer]?.id, season: selectedSeason, episode: selectedEpisode };
    lastPosRef.current = at;
    if (!now && Date.now() - lastSavedRef.current < 30_000) return;
    lastSavedRef.current = Date.now();
    if (currentMediaId) savePosition(currentMediaId, at);
  };
  const notePositionRef = useRef(notePosition);
  notePositionRef.current = notePosition;

  // Servers that report their clock (VidLink, VidZee and others post
  // PLAYER_EVENT with currentTime), for films and episodes alike.
  useEffect(() => {
    if (!isOpen || !isPlaying || playingTrailer) return;
    const onMsg = (e: MessageEvent) => {
      if (!fromFrame(iframeRef.current?.contentWindow, e.source)) return;
      let d: unknown = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      const m = d as { type?: string; data?: { event?: string; currentTime?: number; duration?: number } } | null;
      if (!m || m.type !== 'PLAYER_EVENT' || !m.data) return;
      const { event, currentTime = 0, duration = 0 } = m.data;
      if (event === 'timeupdate' || event === 'pause' || event === 'seeked') {
        notePositionRef.current(currentTime, duration, event === 'pause');
        tellClock(currentTime, duration);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [isOpen, isPlaying, playingTrailer, selectedServer, refreshKey]);

  // In the Android apps every server's picture has a clock (frame-options.js),
  // so Skip Intro and resuming at the minute work beyond the servers that post one.
  useEffect(() => {
    if (!isOpen || !isPlaying || playingTrailer || !canFrameKick()) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { sahrae?: unknown; t?: unknown; d?: unknown; paused?: unknown } | null;
      if (!d || typeof d !== 'object' || d.sahrae !== 'frame-clock' || typeof d.t !== 'number') return;
      if (!fromFrame(iframeRef.current?.contentWindow, e.source)) return;
      const dur = typeof d.d === 'number' && d.d !== Infinity ? d.d : 0;
      // A server that takes a start time but opened at the beginning (VidLink) is moved there, once.
      const want = startAtRef.current;
      if (want && dur > 60) {
        // Asked again until it is there: a player still settling in may drop the first (at most 4 times).
        const there = d.t >= want - 15 || want >= dur - 30 || ++startTriesRef.current > 4;
        // Settled once it has held for 6 s: VidLink goes there and then back to the beginning,
        // and the server just left may still get a word in.
        if (there) {
          if (!startSetRef.current) startSetRef.current = Date.now();
          if (Date.now() - startSetRef.current > 6000 || startTriesRef.current > 4) startAtRef.current = 0;
        }
        else { startSetRef.current = 0; try { iframeRef.current?.contentWindow?.postMessage({ sahrae: 'seek', to: want }, '*'); } catch { /* frame gone */ } return; }
      }
      notePositionRef.current(d.t, dur, d.paused === true);
      tellClock(d.t, dur, d.paused === true);
      // The picture's own clock is the surest word on paused or playing: a server's
      // "pause" message with no "play" after it kept the controls up for good.
      if (typeof d.paused === 'boolean') setPaused(d.paused);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [isOpen, isPlaying, playingTrailer, selectedServer, refreshKey]);

  // The parts to skip, for this film or this episode (services/skipSegments.ts).
  const hasDetails = !!details;
  const animeTitle = isAnime(details);
  useEffect(() => {
    setSegments([]);
    if (!isOpen || !isPlaying || playingTrailer || !currentMediaId || !currentMediaType || !hasDetails) return;
    let live = true;
    loadSegments({ tmdbId: Number(currentMediaId), type: currentMediaType, season: selectedSeason, episode: selectedEpisode, anime: animeTitle })
      .then((list) => { if (live) setSegments(list); });
    return () => { live = false; };
  }, [isOpen, isPlaying, playingTrailer, currentMediaId, currentMediaType, selectedSeason, selectedEpisode, hasDetails, animeTitle]);
  useEffect(() => { setJumpAt(0); }, [currentMediaId, selectedServer, selectedSeason, selectedEpisode]);

  // The server is remembered as soon as it plays, even one that reports no clock.
  useEffect(() => {
    if (!isOpen || !isPlaying || playingTrailer || !currentMediaId) return;
    const id = SERVERS[selectedServer]?.id;
    if (id) savePosition(currentMediaId, { server: id, season: selectedSeason, episode: selectedEpisode });
    // savePosition reads storage fresh; SERVERS ids are fixed while a title is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, playingTrailer, currentMediaId, selectedServer]);

  // Closing the player, or moving to another episode, writes the last second heard.
  useEffect(() => {
    if (!isOpen || !isPlaying || !currentMediaId) return;
    const id = currentMediaId;
    return () => {
      // The position as it was heard, with its own episode and server: by the
      // time this runs the next episode may already be selected.
      const last = lastPosRef.current;
      if (last) savePosition(id, last);
      lastPosRef.current = null;
    };
    // savePosition reads storage fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, currentMediaId, selectedSeason, selectedEpisode]);

  const usingClean = clean.state === 'ready' && !!clean.url;
  const liveChoices = usingClean ? cleanChoices : frameChoices;

  // A server's player listed a 4K size for this title: kept here and told to everyone,
  // so the next viewer starts on it (services/uhd.ts).
  const uhdSeen = !!liveChoices?.quality.some((q) => isUhdLabel(q.label));
  useEffect(() => {
    if (!uhdSeen || !currentMediaType || !currentMediaId) return;
    const id = SERVERS[selectedServer]?.id;
    if (!id) return;
    const keys = uhdKeys(currentMediaType as 'movie' | 'tv', currentMediaId, titleKey(currentMediaType, currentMediaId, selectedSeason, selectedEpisode));
    if (keepUhd(keys, id)) keys.forEach((k) => reportPlay(k, uhdMarker(id), true));
    setUhdHere(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uhdSeen, selectedServer, currentMediaId, selectedSeason, selectedEpisode]);

  // The 4K check (apps, on a TV or big screen, not on Data Saver): when the server playing has no
  // 4K and none is known, a server measured serving 4K is opened out of sight (a silent, held
  // 'sahrae-warm' frame) just long enough for its player to list its sizes; then it is closed.
  // Once per title per visit. What it finds starts the next viewing, here and for everyone.
  const uhdProbedRef = useRef(new Set<string>());
  useEffect(() => {
    if (!isOpen || !isPlaying || playingTrailer || !videoLoaded || dataSaver || uhdHere || uhdSeen) return;
    if (!canFrameKick() || !isBigScreen() || !currentMediaType || !currentMediaId) return;
    const key = titleKey(currentMediaType, currentMediaId, selectedSeason, selectedEpisode);
    const cand = SERVERS.find((sv) => sv.uhd && sv.id !== SERVERS[selectedServer]?.id && !uhdProbedRef.current.has(key + '|' + sv.id) && !failedServersRef.current.includes(sv.id));
    if (!cand) return;
    let frame: HTMLIFrameElement | null = null, done = false;
    const finish = () => { if (done) return; done = true; window.removeEventListener('message', onMsg); try { frame?.remove(); } catch { /* gone */ } };
    const onMsg = (e: MessageEvent) => {
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data as { sahrae?: string; o?: unknown } | null;
      if (!d || d.sahrae !== 'frame-options') return;
      const lists = readFrameOptions(d.o);
      if (!lists || !lists.quality.length) return;
      if (lists.quality.some((q) => isUhdLabel(q.label))) {
        const keys = uhdKeys(currentMediaType as 'movie' | 'tv', currentMediaId, key);
        if (keepUhd(keys, cand.id)) keys.forEach((k) => reportPlay(k, uhdMarker(cand.id), true));
        setUhdHere(cand.id);
      }
      finish();
    };
    // Twenty seconds into the film, so the check never competes with its start.
    const begin = window.setTimeout(() => {
      uhdProbedRef.current.add(key + '|' + cand.id);
      frame = document.createElement('iframe');
      frame.name = 'sahrae-warm';
      frame.setAttribute('aria-hidden', 'true');
      frame.allow = 'autoplay; encrypted-media';
      const url = cand.getUrl(currentMediaType, currentMediaId, selectedSeason, selectedEpisode);
      frame.referrerPolicy = playerReferrer(url);
      frame.style.cssText = 'position:fixed;left:-4px;top:-4px;width:2px;height:2px;opacity:0;pointer-events:none;border:0';
      window.addEventListener('message', onMsg);
      frame.src = url;
      document.body.appendChild(frame);
      window.setTimeout(finish, 25_000);
    }, 20_000);
    return () => { window.clearTimeout(begin); finish(); };
    // SERVERS is fixed while a title is open (poolSnap).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, playingTrailer, videoLoaded, dataSaver, uhdHere, uhdSeen, selectedServer, currentMediaId, selectedSeason, selectedEpisode]);

  // Volume boost into a server's own player (apps): sent once its player has reported,
  // and whenever it changes; its answer says whether it could be applied.
  const frameStreamKey = frameChoices ? `${selectedServer}|${refreshKey}|${selectedSeason}|${selectedEpisode}` : '';
  useEffect(() => {
    if (usingClean || !canFrameKick() || !frameStreamKey) return;
    if (boost <= 1 && boostOk === null) return;
    try { iframeRef.current?.contentWindow?.postMessage({ sahrae: 'boost', g: boost }, '*'); } catch { /* frame gone */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boost, frameStreamKey, usingClean]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { sahrae?: string; ok?: boolean } | null;
      if (!d || d.sahrae !== 'boost-state' || e.source !== iframeRef.current?.contentWindow) return;
      setBoostOk(!!d.ok);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);
  useEffect(() => { setBoostOk(null); }, [selectedServer, usingClean]);
  // Sharpening into a server's own player on a TV: as the stream starts (its frames load
  // at their own pace, so a few times) and whenever the setting changes.
  const sharpStream = isOpen && isPlaying && !playingTrailer && !usingClean && isTelevision() && canFrameKick()
    ? `${currentMediaId}|${selectedServer}|${refreshKey}|${selectedSeason}|${selectedEpisode}` : '';
  const sharpStreamRef = useRef(sharpStream);
  sharpStreamRef.current = sharpStream;
  useEffect(() => {
    if (!sharpStream) return;
    const say = () => { try { iframeRef.current?.contentWindow?.postMessage({ sahrae: 'sharpen', level: sharp }, '*'); } catch { /* frame gone */ } };
    const timers = [300, 2000, 6000, 14000].map((ms) => window.setTimeout(say, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [sharp, sharpStream]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { sahrae?: string; ok?: boolean; why?: string } | null;
      if (!d || d.sahrae !== 'sharpen-state' || e.source !== iframeRef.current?.contentWindow) return;
      onSharpState(!!d.ok, d.why, sharpStreamRef.current);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { setSharpNote(null); }, [selectedServer, usingClean]);
  // The subtitle and audio language picked before, set on each new stream once it says what it has.
  const streamKey = `${currentMediaId}-${selectedServer}-${selectedSeason}-${selectedEpisode}-${refreshKey}-${usingClean ? 'clean' : 'frame'}`;
  const appliedRef = useRef('');
  useEffect(() => {
    const c = liveChoices;
    // A report of the picture's size alone has no sound or subtitles to set yet.
    if (!hasChoices(c) || appliedRef.current === streamKey) return;
    const prefs = readTrackPrefs();
    const aud = c.audio.length > 1 ? trackFor(c.audio, prefs.audio) : null;
    if (aud !== null && aud !== c.audioOn) c.pickAudio(aud);
    const playing = c.audio.find((x) => x.id === (aud ?? c.audioOn))?.label;
    const sub = trackFor(c.subs, subsWanted(prefs, details?.original_language, playing ? languageKey(playing) : null));
    if (sub !== null && sub !== c.subsOn) c.pickSubs(sub);
    // A list often fills in stages (sound first, or Japanese before English): looked at again until it has the wanted one.
    if (sub !== null || !subsWanted(prefs, details?.original_language, playing ? languageKey(playing) : null)) appliedRef.current = streamKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveChoices, streamKey]);
  // Subtitles nudged on this title and server before are nudged again.
  const shiftKey = `${currentMediaType}-${currentMediaId}-${SERVERS[selectedServer]?.id || ''}`;
  const [subShift, setSubShift] = useState(0);
  useEffect(() => { setSubShift(readShift(shiftKey)); }, [shiftKey]);
  const subsShowing = !!liveChoices?.shiftSubs && liveChoices.subsOn !== -1;
  useEffect(() => {
    const by = readShift(shiftKey);
    if (!subsShowing || !by) return;
    const t = window.setTimeout(() => liveChoices?.shiftSubs?.(by), 2500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subsShowing, shiftKey, streamKey]);
  // Anime in Japanese starts on a server with English subtitles (owner, 2026-12-29), unless
  // the viewer picked a server or left off on one. VidFast takes the language in its
  // address, so this works on the website too.
  useEffect(() => {
    if (!isOpen) { animeLeadRef.current = null; return; }
    if (!isPlaying || playingTrailer || !animeEnglish || !currentMediaId || animeLeadRef.current === currentMediaId) return;
    if (manualPickRef.current || resumeServerRef.current || heardRef.current) return;
    const at = SERVERS.findIndex((sv) => sv.id === ANIME_SUB_SERVERS[0]);
    if (at < 0 || isRecentlyDown(ANIME_SUB_SERVERS[0]) || failedServersRef.current.includes(ANIME_SUB_SERVERS[0])) return;
    animeLeadRef.current = currentMediaId;
    setSelectedServer(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, playingTrailer, animeEnglish, currentMediaId]);
  // Still none once the film plays and Sahrae's own list has been asked: on to the next one that may
  // have them. Only the apps can see a server's list.
  const noEnglishHere = animeEnglish && isPlaying && !playingTrailer && videoLoaded && ownAsked && canFrameKick() && !usingClean
    && !offers(liveChoices?.subs || [], 'english') && !(ownSubs || []).some((f) => f.label === 'English');
  useEffect(() => {
    const key = `${currentMediaId}-${selectedSeason}-${selectedEpisode}`;
    if (subsTriedRef.current.key !== key) subsTriedRef.current = { key, ids: [] };
    if (!noEnglishHere) return;
    const t = window.setTimeout(() => {
      if (manualPickRef.current || !heardRef.current) return;
      const here = SERVERS[selectedServer]?.id || '', tried = [...subsTriedRef.current.ids, here];
      subsTriedRef.current.ids = tried;
      const to = ANIME_SUB_SERVERS.find((id) => !tried.includes(id) && !failedServersRef.current.includes(id) && SERVERS.some((sv) => sv.id === id));
      if (!to) return;
      const idx = SERVERS.findIndex((sv) => sv.id === to);
      const at = lastPosRef.current;
      if (at && at.position > 5 && at.season === selectedSeason && at.episode === selectedEpisode) setResumeAt({ s: selectedSeason, e: selectedEpisode, at: Math.floor(at.position) });
      setSwitchNotice({ from: SERVERS[selectedServer].name, to: SERVERS[idx].name, why: 'subs' });
      setSelectedServer(idx);
    }, 8000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noEnglishHere, streamKey, paused]);
  useEffect(() => { applyCueStyle(subSize); }, [subSize]);
  const frameHasChoices = !!frameChoices;
  useEffect(() => {
    if (!frameHasChoices) return;
    try { iframeRef.current?.contentWindow?.postMessage({ sahrae: 'sub-style', size: subSize }, '*'); } catch { /* frame gone */ }
  }, [frameHasChoices, subSize, streamKey]);

  if (!isOpen || !currentMediaId || !currentMediaType || !details) return null;
  const choices = liveChoices;
  // The viewer's pick is remembered for the next stream.
  const nudgeSubs = (tenths: number) => {
    setSubShift(tenths);
    saveShift(shiftKey, tenths);
    choices?.shiftSubs?.(tenths);
  };
  const pickSubs = (c: PlayerChoices, id: number) => {
    appliedRef.current = streamKey;
    c.pickSubs(id);
    const label = c.subs.find((x) => x.id === id)?.label;
    saveTrackPrefs({ subs: id >= 0 && label ? languageKey(label) : null, subsChosen: true });
  };
  const pickAudio = (c: PlayerChoices, id: number) => {
    c.pickAudio(id);
    const label = c.audio.find((x) => x.id === id)?.label;
    if (label) saveTrackPrefs({ audio: languageKey(label) });
  };
  const pickSize = (size: SubSize) => { setSubSize(size); saveTrackPrefs({ size }); };
  // Skip: in place for Sahrae's player and, in the apps, any server; on the
  // website only where the server takes a start time (a reload at that second).
  const webJump = !nativeShell && START_AT_SERVERS.includes(SERVERS[selectedServer]?.id || '');
  const canSeek = usingClean || canFrameKick() || webJump;
  const seekTo = (to: number) => {
    if (usingClean) { cleanSeekRef.current?.(to); return; }
    if (canFrameKick()) { try { iframeRef.current?.contentWindow?.postMessage({ sahrae: 'seek', to }, '*'); } catch { /* frame gone */ } return; }
    if (webJump) { setJumpAt(to); setRefreshKey((k) => k + 1); }
  };

  // The phone and tablet apps: the player's own controls for every server
  // (±10 s, subtitles, quality), through Sahrae's player or the frame helper.
  // The website cannot reach into another site's player; there its own bar is in reach.
  const appControls = !isTelevision() && !playingTrailer && (usingClean || canFrameKick()) && !removedNow;
  // Subtitles and the volume boost: wherever Sahrae can reach the player, the TV too
  // (owner, 2026-11-20: "ensure the captions button is there when watching").
  const trackReach = !playingTrailer && (usingClean || canFrameKick()) && !removedNow;
  // The website, a server's own player: Sahrae cannot reach into it. A server that takes a
  // subtitle language in its address (VidFast) is reopened with it; on the others the
  // player's own CC button is the way, and Sahrae says where it is.
  const webSubs = !playingTrailer && !trackReach && !removedNow && isPlaying;
  const subParam = !!SUB_PARAM_SERVERS[SERVERS[selectedServer]?.id || ''];
  const subParamServer = SERVERS.findIndex((sv) => !!SUB_PARAM_SERVERS[sv.id]);
  const WEB_SUB_LANGS = ['en', 'fr', 'es', 'pt', 'ar', 'sw', 'de', 'it', 'hi', 'ja', 'ko', 'zh'];
  const webSubNow = subsWanted(readTrackPrefs(), details.original_language, null);
  const pickWebSubs = (code: string | null) => {
    saveTrackPrefs({ subs: code ? languageLabel(code).toLowerCase() : null, subsChosen: true });
    setShowWebSubs(false);
    // Reopened with the language, at the minute it had reached where the server takes a start time.
    const at = lastPosRef.current?.position || 0;
    if (at > 5 && START_AT_SERVERS.includes(SERVERS[selectedServer]?.id || '')) setJumpAt(Math.floor(at));
    setRefreshKey((k) => k + 1);
  };
  const nudge = (by: number) => {
    const at = lastPosRef.current;
    if (!at || !(at.position > 0)) return;
    const to = Math.max(0, at.duration > 0 ? Math.min(at.duration - 2, at.position + by) : at.position + by);
    lastPosRef.current = { ...at, position: to };
    seekTo(to);
    haptics.tap();
  };

  // TV, a server's own player: the remote's controls over it (ui/TvTransport.tsx).
  const tvTransportOn = isTelevision() && canFrameKick() && !usingClean && videoLoaded && !removedNow;
  const openStrip = () => { window.dispatchEvent(new CustomEvent('sahrae:tv-edge', { detail: 'up', cancelable: true })); };

  const dynamicServers = [...SERVERS];
  // Servers that have played on this device lately (services/serverHealth.ts).
  const playsHere = new Set(provenHere(SERVERS.map((sv) => sv.id)));

  const currentServerObj = dynamicServers[selectedServer] || dynamicServers[0];
  // Servers that take a start time open at the minute it was left (services/resume.ts).
  // A server that takes a subtitle language opens with the one this title wants (trackPrefs.subsWanted).
  const subsCode = langCode(subsWanted(readTrackPrefs(), details.original_language, null));
  const src = withSubs(withStartAt(currentServerObj.getUrl(currentMediaType, currentMediaId || 0, selectedSeason, selectedEpisode), currentServerObj.id, jumpAt || startAtNow), currentServerObj.id, subsCode);

  
  const videos = details?.videos?.results || [];
  const trailer = videos.find(v => v.site === 'YouTube' && v.type === 'Trailer' && v.iso_639_1 === 'en')
    || videos.find(v => v.site === 'YouTube' && v.type === 'Trailer')
    || videos.find(v => v.site === 'YouTube' && v.iso_639_1 === 'en')
    || videos.find(v => v.site === 'YouTube');

  const heroTrailerKey = trailer && !isTelevision() && trailerAllowed({
    dataSaver: dataSaver,
    reduceMotion: typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
    lowGfx: false,
  }) ? trailer.key : null;

  const trailerStage = playingTrailer && typeof document !== 'undefined' ? createPortal(
    <div ref={trailerStageRef} role="dialog" aria-label="Trailer" data-tv-layer className="trailer-stage fixed inset-0 z-[160] bg-black flex items-center justify-center">
      <iframe
        key={playingTrailer}
        src={`https://www.youtube-nocookie.com/embed/${playingTrailer}?autoplay=1&rel=0&showinfo=0&modestbranding=1&iv_load_policy=3&playsinline=1&enablejsapi=1&${NO_CC}`}
        onLoad={(e) => keepCaptionsOff(e.currentTarget)}
        title="Trailer"
        className="w-full h-full border-none bg-black"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
      />
      <div className="absolute top-0 inset-x-0 pt-[max(env(safe-area-inset-top),1rem)] px-4 md:px-8 pb-10 flex items-center justify-between gap-3 bg-gradient-to-b from-black/75 to-transparent pointer-events-none">
        <button type="button" onClick={() => setPlayingTrailer(null)} data-tv-focusable data-tv-close data-tv-autofocus aria-label="Close trailer"
          className="pointer-events-auto w-11 h-11 grid place-items-center rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white ring-1 ring-white/20 transition-colors">
          <X className="w-5 h-5" />
        </button>
        {!removedNow && (
          <button type="button" onClick={() => { setPlayingTrailer(null); setIsPlaying(true); }} data-tv-focusable
            className="pointer-events-auto h-11 px-5 rounded-full bg-white text-zinc-950 font-bold text-sm flex items-center gap-2 shadow-lg active:scale-[0.98] transition-transform">
            <Play className="w-4 h-4 fill-current" /> Watch {currentMediaType === 'tv' ? 'the series' : 'the film'}
          </button>
        )}
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <>
      {trailerStage}
      <div id="player-modal-container" role="dialog" aria-modal="true" aria-label={details?.title || details?.name || "Title details"} ref={modalTrapRef} data-tv-layer className="fixed inset-0 z-[100] flex justify-center bg-black/60 backdrop-blur-sm overflow-y-auto scroll-smooth py-[5vh] px-4 custom-scrollbar" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="relative w-full max-w-[900px] bg-zinc-950 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-300 ring-1 ring-zinc-800 h-fit">
          {!(isPlaying || playingTrailer) && <button onClick={onClose} data-tv-close aria-label="Close" title="Close" className="absolute top-4 right-4 z-50 w-10 h-10 flex items-center justify-center bg-zinc-950/60 hover:bg-zinc-800 backdrop-blur rounded-full text-white ring-1 ring-white/20 transition-all">
            <X className="w-5 h-5"/>
          </button>}

          {(isPlaying || playingTrailer) ? (
            // Two zones that never overlap. The server's player owns the whole
            // video frame, its own controls included; Sahrae's controls live in
            // the bar beneath it. They used to float over the frame, on top of
            // the provider's buttons, and on a phone (no hover) they stayed
            // invisible yet still took the taps meant for the player.
            <div ref={playingTrailer ? undefined : playerContainerRef} className={`player-shell relative flex flex-col bg-black${maxed && !playingTrailer ? ' is-max' : ''}`}>
              <div className="player-frame relative w-full aspect-video bg-black">
                {removedNow && !playingTrailer ? (
                  <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <p className="text-white font-bold text-lg">Not available on Sahrae</p>
                    <p className="text-zinc-400 text-sm max-w-md">This title was removed at the request of its rights holder.</p>
                    <button onClick={() => openLegal('copyright')} data-tv-focusable className="text-amber-400 text-sm font-semibold underline">About removals</button>
                  </div>
                ) : playingTrailer ? (
                  // The trailer itself plays on its full-screen stage (below), over this.
                  <div className="absolute inset-0 bg-black" />
                ) : (
                  <>
                    {clean.state === 'ready' && clean.url ? (
                      <CleanPlayer
                        key={clean.url}
                        src={clean.url}
                        picture={dataSaver ? 'saver' : picture}
                        onPlaying={() => { window.dispatchEvent(new Event('sahrae:embed-media')); setTimeout(enterFullscreen, 300); }}
                        startAt={startAtNow}
                        onProgress={(t, d) => notePosition(t, d)}
                        onClock={tellClock}
                        seekRef={cleanSeekRef}
                        onFullscreen={isTelevision() ? undefined : toggleFullScreen}
                        isFull={fsActive}
                        onEnded={() => window.dispatchEvent(new Event(CLEAN_ENDED))}
                        onFail={(why) => { console.info('[sahrae-player]', JSON.stringify({ server: cleanServer?.id, playFailed: why })); setClean({ state: 'failed', why }); }}
                        onChoices={setCleanChoices}
                        ownSubs={ownSubs}
                        boost={boost}
                        onBoost={setBoostOk}
                        sharpen={isTelevision() ? sharp : 0}
                        onSharpen={(ok, why) => onSharpState(ok, why, `clean|${currentMediaId}|${selectedSeason}|${selectedEpisode}`)}
                      />
                    ) : clean.state === 'resolving' ? null : (
                    // On a TV, OK presses the server's own play button (services/nativeTap.ts).
                    <div ref={serverFrameRef} className="absolute inset-0" data-tv-noring
                      // On a TV the picture always holds the remote, so Up opens the server strip;
                      // without it the first stop was the native server list (QA, as in Live Sports).
                      {...(isTelevision() ? { tabIndex: -1, 'data-tv-focusable': true, 'data-tv-initial': true } : {})}
                      {...(canTap() ? {
                        tabIndex: 0, 'data-tv-focusable': true, 'aria-label': 'Play',
                        onClick: (e: React.MouseEvent<HTMLDivElement>) => {
                          if (e.detail !== 0) return;
                          if (tvTransportOn && transportRef.current?.key('Enter', false)) return;
                          if (!tellFrame(e.currentTarget.querySelector('iframe'), 'toggle')) tapCenterOf(e.currentTarget, e.currentTarget);
                        },
                      } : {})}
                      {...(tvTransportOn ? {
                        'data-tv-keys': true,
                        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                          if (document.documentElement.classList.contains('tv-pointer')) return;
                          if (e.key === 'ArrowUp') { e.preventDefault(); openStrip(); return; }
                          // OK reaches the picture as a click (spatial navigation), handled above.
                          if (e.key === 'Enter') return;
                          if (transportRef.current?.key(e.key, e.repeat)) e.preventDefault();
                        },
                      } : {})}>
                    <iframe
                      key={`player-${refreshKey}-${shieldOn ? 'shield' : 'open'}-${currentServerObj.id}`}
                      ref={iframeRef}
                      src={src}
                      frameBorder="0"
                      // `clipboard-write` was granted to the embeds and is now gone:
                      // it let a hostile ad script silently replace the contents of
                      // the user's clipboard, and no player needs it.
                      allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                      allowFullScreen
                      referrerPolicy={playerReferrer(src)}
                      // Ad Shield. On the WEB this sandbox is the only thing that
                      // can actually stop a cross-origin embed popping windows or
                      // hijacking the tab — no parent-page JS can reach inside it.
                      // On ANDROID it is left off: the native shell already blocks
                      // popups properly, and sandboxing there only trips the
                      // providers' anti-tamper check for no gain. Some providers
                      // refuse to play when sandboxed, which is why this is a
                      // toggle and why the server picker sits right below.
                      sandbox={playerSandbox(shieldOn, src)}
                      // On a TV, full screen once the embed has loaded (enterFullscreen).
                      onLoad={() => { setVideoLoaded(true); setLoadPct(100); if (loadTimerRef.current) clearInterval(loadTimerRef.current); if (slowTimerRef.current) clearTimeout(slowTimerRef.current); setTimeout(enterFullscreen, 600); }}
                      className="w-full h-full absolute inset-0 bg-black"
                      title="Video Player"
                    />
                    </div>
                    )}
                    {/* Netflix-style loading ring + slow-load recovery (Reload / Next server) */}
                    {!videoLoaded && (
                      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/85 pointer-events-none">
                        <div className="relative w-20 h-20">
                          <svg viewBox="0 0 48 48" className="w-20 h-20 -rotate-90">
                            <circle cx="24" cy="24" r="20" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="4" />
                            <circle cx="24" cy="24" r="20" fill="none" style={{ stroke: 'var(--acc-400)', transition: 'stroke-dashoffset 0.3s ease' }} strokeWidth="4" strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 * (1 - loadPct / 100)} />
                          </svg>
                          <span className="absolute inset-0 flex items-center justify-center text-white font-bold text-sm">{Math.round(loadPct)}%</span>
                        </div>
                        <p className="text-zinc-300 text-sm mt-4 font-medium px-6 text-center max-w-full truncate">Loading {details.title || details.name}…</p>
                        {slowLoad && (
                          <div className="pointer-events-auto mt-5 flex flex-col items-center gap-3 px-6">
                            <p className="text-zinc-400 text-xs text-center max-w-xs">Still loading? Reload, or switch to another server.</p>
                            <div className="flex gap-2">
                              <button onClick={() => setRefreshKey(k => k + 1)} data-tv-focusable className="px-4 py-2 bg-white text-black text-sm font-bold rounded-full flex items-center gap-2 active:scale-95"><RefreshCw className="w-4 h-4" /> Reload</button>
                              <button onClick={() => setSelectedServer(s => (s + 1) % dynamicServers.length)} data-tv-focusable className="px-4 py-2 bg-zinc-800 text-white text-sm font-bold rounded-full flex items-center gap-2 border border-white/15 active:scale-95"><Server className="w-4 h-4" /> Next server</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {tvTransportOn && (
                      <TvTransport apiRef={transportRef} picture={serverFrameRef} onSeek={seekTo}
                        onToggle={() => { tellFrame(iframeRef.current, 'toggle'); }} onSettings={openStrip}
                        title={currentMediaType === 'tv' ? `${details.name || details.title || ''} · S${selectedSeason} E${selectedEpisode}` : (details.title || details.name)} />
                    )}
                    {videoLoaded && (
                      <SkipButton segments={segments} hasNext={hasNextEpisode()} canSeek={canSeek} hidden={upNext !== null || strip.open}
                        onSeek={seekTo} onNext={playNextNow} />
                    )}
                    {upNext !== null && (() => {
                      const sameSeason = details.seasons?.find((x) => x.season_number === selectedSeason);
                      const nextInSeason = !!sameSeason && selectedEpisode < sameSeason.episode_count;
                      const nS = nextInSeason ? selectedSeason : selectedSeason + 1;
                      const nE = nextInSeason ? selectedEpisode + 1 : 1;
                      const nextName = nextInSeason ? playingSeasonDetails?.episodes?.find((x) => x.episode_number === nE)?.name : undefined;
                      return (
                        <div role="alert" className="absolute bottom-6 right-6 z-40 w-[min(20rem,calc(100%-3rem))] bg-zinc-950/95 border border-white/15 text-white rounded-xl p-4 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Next episode in {upNext}</p>
                          <p className="text-sm font-bold mt-1 truncate">S{nS} E{nE}{nextName ? ` · ${nextName}` : ''}</p>
                          <div className="h-1 mt-3 rounded-full bg-white/15 overflow-hidden">
                            <div className="h-full bg-amber-400 transition-[width] duration-1000 ease-linear" style={{ width: `${((UP_NEXT_S - upNext + 1) / UP_NEXT_S) * 100}%` }} />
                          </div>
                          <div className="flex gap-2 mt-3">
                            <button onClick={playNextNow} data-tv-focusable data-tv-autofocus
                              className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-bold flex items-center gap-1.5 active:scale-95"><Play className="w-3.5 h-3.5 fill-current" /> {'Play now'}</button>
                            <button onClick={stopUpNext} data-tv-focusable
                              className="px-3.5 py-1.5 rounded-full bg-zinc-800 text-white text-xs font-bold border border-white/15 active:scale-95">Cancel</button>
                          </div>
                        </div>
                      );
                    })()}
                    {isSandboxed && (['superembed', 'vidsrcpro', '2embed', 'vidbinge', 'multiembed', 'vidsrcnet', 'vidsrcme', 'embedsu'].includes(currentServerObj.id)) && (
                      <div className="absolute top-0 left-0 w-full z-40 bg-[#e50914]/95 text-white text-xs md:text-sm font-bold px-4 py-3 flex flex-col md:flex-row items-center justify-center gap-3 md:gap-4 text-center backdrop-blur shadow-2xl border-b border-white/20 animate-in slide-in-from-top-2">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        <span>This page is shown inside another site, which blocks the player. <b>Open Sahrae in its own tab to watch.</b></span>
                        <a href={window.location.href} target="_blank" rel="noopener noreferrer" className="bg-white text-[#e50914] px-4 py-1.5 rounded-full whitespace-nowrap hover:bg-zinc-200 transition-colors shadow-lg active:scale-95 flex items-center gap-1">
                          Open Sahrae App Natively <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </>
                )}
              </div>

              {!playingTrailer && (
                <div className="flex flex-col gap-2 px-2 pt-2 empty:hidden">
                  {showAdNotice && (
                    <div className="bg-zinc-950/95 border border-amber-500/30 text-white rounded-xl p-4 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-500">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-bold text-amber-400">Ad Shield protected you</h4>
                            <button onClick={() => setShowAdNotice(false)} className="text-zinc-400 hover:text-white transition-colors ml-2">
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                            A background pop-up was blocked or opened. <b>Simply close the ad tab</b> to resume watching without interruption!
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {countdown && (
                    <div role="alert" className="bg-zinc-950/95 border border-amber-400/40 text-white rounded-xl p-4 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 rounded-lg bg-amber-400/15 text-amber-300">
                          <Server className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-bold text-amber-300">{countdown.left === null ? `Is ${countdown.from} playing?` : `${countdown.from} isn't starting`}</h4>
                          <p className="text-xs text-zinc-300 mt-1 leading-relaxed">{countdown.left === null ? `If not, ${countdown.to} is next.` : `Switching to ${countdown.to} in ${countdown.left}…`}</p>
                          <div className="flex gap-2 mt-3">
                            <button onClick={() => { if (countdownTimerRef.current) clearInterval(countdownTimerRef.current); countdownTimerRef.current = null; setCountdown(null); autoSwitch(); }} data-tv-focusable data-tv-autofocus
                              className="px-3.5 py-1.5 rounded-full bg-amber-400 text-amber-950 text-xs font-bold active:scale-95">{countdown.left === null ? `Try ${countdown.to}` : 'Switch now'}</button>
                            {countdown.left === null ? (
                              <button onClick={() => { const id = SERVERS[selectedServer]?.id; if (id) markWorking(id); heardRef.current = true; setCountdown(null); }} data-tv-focusable
                                className="px-3.5 py-1.5 rounded-full bg-zinc-800 text-white text-xs font-bold border border-white/15 active:scale-95">It's playing</button>
                            ) : (
                              <button onClick={() => keepTryingRef.current()} data-tv-focusable
                                className="px-3.5 py-1.5 rounded-full bg-zinc-800 text-white text-xs font-bold border border-white/15 active:scale-95">Keep trying</button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  {switchNotice && (
                    <div role="status" aria-live="polite" className="bg-zinc-950/95 border border-amber-400/30 text-white rounded-xl p-4 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 rounded-lg bg-amber-400/15 text-amber-300">
                          <Server className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-bold text-amber-300">Switched server</h4>
                          <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                            {switchNotice.why === 'subs' ? `No English subtitles on ${switchNotice.from}, so you're now on ${switchNotice.to}.` : `${switchNotice.from} didn't start, so you're now on ${switchNotice.to}.`}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                  {showServerDeadNotice && (
                    <div className="bg-zinc-950/95 border border-red-500/30 text-white rounded-xl p-4 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
                      <div className="flex items-start gap-3">
                        <div className="p-1.5 rounded-lg bg-red-500/15 text-red-400">
                          <AlertTriangle className="w-5 h-5 animate-pulse" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-bold text-red-400">Server marked offline</h4>
                            <button onClick={() => setShowServerDeadNotice(false)} className="text-zinc-400 hover:text-white transition-colors ml-2">
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                            We've flagged that server down in your session and successfully switched you to the next server.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!barVisible && (barHidden || fsActive) && (paused === null || !isTelevision()) && (
                // A quiet way back to the controls (a remote has its keys; a finger on a
                // server's picture never reaches this page on the website).
                <button onClick={showBar} data-tv-focusable title="Show controls" aria-label="Show controls"
                  className="dark absolute top-2 left-2 z-30 w-8 h-8 grid place-items-center rounded-full bg-black/40 text-white/70 hover:text-white">
                  <ChevronDown className="w-4 h-4" />
                </button>
              )}
              {!barVisible && fsActive && !barHidden && !isTelevision() && (
                // The mouse at the top edge brings the controls, over a server's picture too.
                <div aria-hidden onPointerMove={(e) => { if (e.pointerType === 'mouse') peekBar(BAR_IDLE_MS); }}
                  className="absolute inset-x-12 top-0 z-20 h-10" />
              )}
              {strip.open && (
                <TvServerStrip
                  servers={dynamicServers.map((sv, i) => ({ id: sv.id || String(i), label: (sv.name || `Server ${i + 1}`).split(' · ')[0], detail: playsHere.has(sv.id) ? 'plays here' : crowd.good.has(sv.id) ? 'works for others' : undefined, down: failedServers.includes(sv.id) }))}
                  active={selectedServer}
                  choices={choices}
                  original={details.original_language}
                  subSize={subSize}
                  onSubs={(id) => choices && pickSubs(choices, id)}
                  onAudio={(id) => choices && pickAudio(choices, id)}
                  onSize={pickSize}
                  subShift={subShift}
                  onShift={choices?.shiftSubs ? nudgeSubs : undefined}
                  boost={trackReach ? { value: boost, ok: boostOk, onPick: setBoost } : undefined}
                  picture={trackReach ? { value: sharp, note: sharpNote, onPick: setSharp } : undefined}
                  qualityNote={trackReach ? qualityNote(choices) : undefined}
                  subsNote={trackReach ? (videoLoaded ? 'This server lists no subtitles for this title. Another server may.' : 'The subtitles appear here once the film starts.') : undefined}
                  onDone={strip.close}
                  onPick={(i) => { pickServer(i); strip.close(); }}>
                  {pointerOffered && !(clean.state === 'ready' && clean.url) && (
                    <button type="button" onClick={() => { strip.close(); setPointerOn(true); }} tabIndex={0} data-tv-focusable
                      className="shrink-0 h-12 px-5 rounded-full text-base font-bold flex items-center gap-2 bg-white/15 text-white"><MousePointer2 className="w-4 h-4" /> Pointer</button>
                  )}
                </TvServerStrip>
              )}
              <div className={`flex flex-wrap items-center gap-1.5 px-2 py-2 ${fsActive
                ? `dark absolute inset-x-0 top-0 z-30 pb-8 bg-gradient-to-b from-black/90 via-black/60 to-transparent transition-opacity duration-300 ${strip.open ? 'invisible' : barVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`
                : barHidden ? 'hidden' : 'relative bg-zinc-950 border-t border-white/10'}`}>
                {/* Three controls, as the owner asked (2026-11-01): the server, full
                    screen, and close. The rest (report, hide, together, audio,
                    reload, data used) crowded the bar over the film. */}
                {playingTrailer ? <div className="flex-1" /> : (
                  <>
                    {/* Switch server while watching: the fix for "content isn't available". */}
                    <label className="relative h-10 shrink-0 min-w-0">
                      <span className="sr-only">Server</span>
                      <Server className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-white/70 pointer-events-none" />
                      <select value={selectedServer} onChange={e => pickServer(Number(e.target.value))} data-tv-focusable aria-label="Switch server" title="Switch server if it won't play"
                        className="h-10 max-w-[60vw] bg-white/10 hover:bg-white/20 text-white text-sm font-semibold rounded-full pl-9 pr-8 border-none outline-none cursor-pointer appearance-none truncate">
                        {dynamicServers.map((server, idx) => {
                          const isDown = failedServers.includes(server.id);
                          return (
                            <option key={server.id} value={idx} className="bg-zinc-900 text-white">
                              {`${(server.name || `Server ${idx + 1}`).split(' · ')[0]}${uhdHere === server.id ? ' · 4K' : ''}${isDown ? ' (down)' : playsHere.has(server.id) ? ' · plays here' : crowd.good.has(server.id) ? ' · works for others' : ''}`}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-white/70 pointer-events-none" />
                    </label>
                    {/* Back and ahead 10 s, on every server the app can reach into
                        (owner, 2026-11-15). The TV has its own (ui/TvTransport.tsx). */}
                    {appControls && (
                      <>
                        <button onClick={() => nudge(-10)} title="Back 10 seconds" aria-label="Back 10 seconds"
                          className="h-10 px-2.5 shrink-0 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1 transition-colors active:scale-95">
                          <RotateCcw className="w-4 h-4" /> 10
                        </button>
                        <button onClick={() => nudge(10)} title="Ahead 10 seconds" aria-label="Ahead 10 seconds"
                          className="h-10 px-2.5 shrink-0 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1 transition-colors active:scale-95">
                          10 <RotateCw className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {/* Previous and next episode, on every server (QA: next only came with the
                        up-next countdown, which needs a player clock most servers do not send). */}
                    {currentMediaType === 'tv' && (
                      <>
                        <button onClick={() => { stopUpNext(); handleSkipEpisode('prev'); }} disabled={!hasPrevEpisode()} title="Previous episode" aria-label="Previous episode" data-tv-focusable data-bar="prev-ep"
                          className="h-10 w-10 shrink-0 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors active:scale-95 disabled:opacity-35">
                          <SkipBack className="w-4 h-4 fill-current" />
                        </button>
                        <button onClick={() => playNextNow()} disabled={!hasNextEpisode()} title="Next episode" aria-label="Next episode" data-tv-focusable data-bar="next-ep"
                          className="h-10 px-3 shrink-0 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-semibold flex items-center gap-1.5 transition-colors active:scale-95 disabled:opacity-35">
                          <SkipForward className="w-4 h-4 fill-current" /> <span className="hidden sm:inline">Next episode</span>
                        </button>
                      </>
                    )}
                    <div className="flex-1" />
                    {/* The same buttons in the same places on every server (owner, 2026-12-09:
                        "uniformity across all the different servers"). A server without a
                        choice keeps the button; its panel says what that server sends. */}
                    {trackReach && (
                      <button onClick={() => { setShowLangs((v) => !v); setShowChoices(false); setShowBoost(false); }} aria-expanded={showLangs} title="Audio & Subtitles" aria-label="Audio and subtitles" data-tv-focusable data-bar="langs"
                        className={`h-10 px-3 shrink-0 rounded-full text-sm font-semibold flex items-center gap-1.5 transition-colors active:scale-95 ${hasLanguages(choices) && choices && choices.subsOn >= 0 ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20 text-white'}`}>
                        <Subtitles className="w-4 h-4" /> <span className="hidden sm:inline">Audio &amp; Subtitles</span>
                      </button>
                    )}
                    {appControls && (
                      <button onClick={() => { setShowChoices((v) => !v); setShowLangs(false); }} aria-expanded={showChoices} title="Quality" aria-label="Quality" data-bar="quality"
                        className="h-10 px-3 shrink-0 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-semibold flex items-center gap-1.5 transition-colors active:scale-95">
                        <Gauge className="w-4 h-4" /> {choices && choices.quality.length > 1 ? honestQuality(choices).label : 'Quality'}
                      </button>
                    )}
                    {webSubs && (
                      <button onClick={() => { setShowWebSubs((v) => !v); setShowBoost(false); }} aria-expanded={showWebSubs} title="Subtitles" aria-label="Subtitles" data-tv-focusable data-bar="subs"
                        className={`h-10 px-3 shrink-0 rounded-full text-sm font-semibold flex items-center gap-1.5 transition-colors active:scale-95 ${subParam && webSubNow ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20 text-white'}`}>
                        <Subtitles className="w-4 h-4" /> <span className="hidden sm:inline">Subtitles</span>
                      </button>
                    )}
                    {trackReach && (
                      <button onClick={() => { setShowBoost((v) => !v); setShowLangs(false); setShowChoices(false); setShowWebSubs(false); }} aria-expanded={showBoost} title="Volume boost" aria-label="Volume boost" data-tv-focusable data-bar="boost"
                        className={`h-10 px-3 shrink-0 rounded-full text-sm font-semibold flex items-center gap-1.5 transition-colors active:scale-95 ${boost > 1 && boostOk !== false ? 'bg-amber-500 text-amber-950' : 'bg-white/10 hover:bg-white/20 text-white'}`}>
                        <Volume2 className="w-4 h-4" /> {boost > 1 ? `${Math.round(boost * 100)}%` : <span className="hidden sm:inline">Boost</span>}
                      </button>
                    )}
                    {pointerOffered && !(clean.state === 'ready' && clean.url) && (
                      <button onClick={() => setPointerOn(true)} data-tv-focusable title="Pointer: use the server's own controls (quality, volume, settings)" aria-label="Use the pointer on the player"
                        className="h-10 px-3 shrink-0 rounded-full bg-white/10 hover:bg-white/20 text-white text-sm font-semibold flex items-center gap-1.5 transition-colors active:scale-95">
                        <MousePointer2 className="w-4 h-4" /> Pointer
                      </button>
                    )}
                    <button onClick={toggleFullScreen} data-tv-focusable title={fsActive ? 'Exit full screen' : 'Full screen'} aria-label={fsActive ? 'Exit full screen' : 'Full screen'}
                      className="w-10 h-10 shrink-0 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors active:scale-95">
                      {fsActive ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                    </button>
                  </>
                )}
                {pointerOn && <TvPointer area={serverFrameRef.current} onExit={() => setPointerOn(false)} />}
                <button onClick={() => { if (playingTrailer) { setPlayingTrailer(null); return; } onClose(); }} data-tv-focusable data-tv-close title="Close" aria-label="Close" className="w-10 h-10 shrink-0 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"><X className="w-4 h-4" /></button>
                {!playingTrailer && trackReach && showBoost && (
                  <div role="dialog" data-tv-layer aria-label="Volume boost"
                    className={`absolute ${fsActive ? 'top-full mt-1' : 'bottom-full mb-2'} right-2 z-50 w-64 bg-zinc-950/95 rounded-xl border border-white/15 shadow-2xl p-2 animate-in fade-in duration-150`}>
                    <button type="button" data-tv-close className="sr-only" tabIndex={-1} aria-label="Close" onClick={() => { setShowBoost(false); backToBar('boost'); }} />
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-2 pt-1 pb-2 flex items-center gap-1.5"><Volume2 className="w-3.5 h-3.5" /> Volume boost</p>
                    {[1, 1.5, 2, 3].map((g) => (
                      <button key={g} onClick={() => { setBoost(g); setShowBoost(false); }} data-tv-focusable
                        className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold flex items-center justify-between transition-colors ${boost === g ? 'bg-amber-500 text-amber-950' : 'text-white hover:bg-white/10'}`}>
                        {g === 1 ? 'Normal' : `${g * 100}%`} {boost === g && <Check className="w-4 h-4" />}
                      </button>
                    ))}
                    <p className="text-[11px] text-zinc-500 px-2 pt-2 leading-snug">{boostOk === false
                      ? 'This server\'s sound cannot be boosted. Another server may allow it.'
                      : 'Louder than the film alone, with a limiter so loud scenes do not crack. Kept for the next film.'}</p>
                  </div>
                )}
                {!playingTrailer && webSubs && showWebSubs && (
                  <div role="dialog" data-tv-layer aria-label="Subtitles"
                    className={`absolute ${fsActive ? 'top-full mt-1' : 'bottom-full mb-2'} right-2 z-50 w-[min(22rem,calc(100vw-1rem))] max-h-[70vh] overflow-y-auto bg-zinc-950/95 rounded-xl border border-white/15 shadow-2xl p-4 animate-in fade-in duration-150`}>
                    <button type="button" data-tv-close className="sr-only" tabIndex={-1} aria-label="Close" onClick={() => { setShowWebSubs(false); backToBar('subs'); }} />
                    <p className="text-base font-bold text-white mb-2">Subtitles</p>
                    {subParam ? (
                      <>
                        {[null, ...WEB_SUB_LANGS].map((code) => {
                          const key = code ? languageLabel(code).toLowerCase() : null;
                          const on = (webSubNow || null) === key;
                          return (
                            <button key={code || 'off'} onClick={() => pickWebSubs(code)} data-tv-focusable
                              className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors ${on ? 'text-white font-bold' : 'text-zinc-400 hover:text-white hover:bg-white/5'}`}>
                              <Check className={`w-4 h-4 shrink-0 ${on ? '' : 'invisible'}`} /> {code ? languageLabel(code) : 'Off'}
                            </button>
                          );
                        })}
                        <p className="text-[11px] text-zinc-500 mt-3 leading-snug">The server reopens with your choice, at the minute you had reached.</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm text-zinc-300 leading-snug">On this server the subtitles are in its own player: tap the <b>CC</b> button on the picture (bottom right, beside its settings).</p>
                        {subParamServer >= 0 && (
                          <button onClick={() => { setShowWebSubs(false); pickServer(subParamServer); }} data-tv-focusable
                            className="mt-3 h-9 px-4 rounded-full bg-white text-black text-sm font-bold active:scale-95">
                            Switch to {(SERVERS[subParamServer]?.name || 'VidFast').split(' · ')[0]}: it opens with your language
                          </button>
                        )}
                        <p className="text-[11px] text-zinc-500 mt-3 leading-snug">In the Sahrae apps the subtitles of every server are chosen here.</p>
                      </>
                    )}
                  </div>
                )}
                {!playingTrailer && showLangs && hasLanguages(choices) && (
                  <div role="dialog" data-tv-layer aria-label="Audio and subtitles"
                    className={`absolute ${fsActive ? 'top-full mt-1' : 'bottom-full mb-2'} right-2 z-50 w-[min(34rem,calc(100vw-1rem))] max-h-[70vh] overflow-y-auto bg-zinc-950/95 backdrop-blur rounded-xl border border-white/15 shadow-2xl p-4 animate-in fade-in duration-150`}>
                    <button type="button" data-tv-close className="sr-only" tabIndex={-1} aria-label="Close" onClick={() => { setShowLangs(false); backToBar('langs'); }} />
                    <div className={`grid gap-5 ${choices.audio.length > 1 ? 'sm:grid-cols-2' : ''}`}>
                      {choices.audio.length > 1 && (
                        <div>
                          <p className="text-base font-bold text-white mb-2">Audio</p>
                          {choices.audio.map((c) => (
                            <button key={c.id} onClick={() => pickAudio(choices, c.id)} className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors ${c.id === choices.audioOn ? 'text-white font-bold' : 'text-zinc-400 hover:text-white hover:bg-white/5'}`}>
                              <Check className={`w-4 h-4 shrink-0 ${c.id === choices.audioOn ? '' : 'invisible'}`} />
                              <span className="truncate">{c.label}</span>
                              {isOriginal(c.label, details.original_language) && <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-zinc-400 border border-white/20 rounded px-1.5 py-0.5">Original</span>}
                            </button>
                          ))}
                        </div>
                      )}
                      <div>
                        <p className="text-base font-bold text-white mb-2">Subtitles</p>
                        {[{ id: -1, label: 'Off' }, ...choices.subs].map((c) => (
                          <button key={c.id} onClick={() => pickSubs(choices, c.id)} className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors ${c.id === choices.subsOn ? 'text-white font-bold' : 'text-zinc-400 hover:text-white hover:bg-white/5'}`}>
                            <Check className={`w-4 h-4 shrink-0 ${c.id === choices.subsOn ? '' : 'invisible'}`} />
                            <span className="truncate">{c.label}</span>
                          </button>
                        ))}
                        {!choices.subs.length && <p className="px-3 pt-1 text-xs text-zinc-500">This server has no subtitles for this title. Another server may.</p>}
                        {choices.subs.length > 0 && (
                          <div className="mt-3 px-3">
                            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">Size</p>
                            <div className="flex gap-2">
                              {(['S', 'M', 'L'] as const).map((z) => (
                                <button key={z} onClick={() => pickSize(z)} aria-pressed={subSize === z}
                                  className={`h-9 px-3 rounded-full text-sm font-bold transition-colors ${subSize === z ? 'bg-white text-black' : 'bg-white/10 text-white hover:bg-white/20'}`}>
                                  {z === 'S' ? 'Small' : z === 'M' ? 'Medium' : 'Large'}
                                </button>
                              ))}
                            </div>
                            {choices.shiftSubs && choices.subsOn !== -1 && (<>
                              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 mt-3 mb-2">Timing</p>
                              <div className="flex flex-wrap gap-2">
                                {SHIFTS.map((t) => (
                                  <button key={t} onClick={() => nudgeSubs(t)} aria-pressed={subShift === t}
                                    className={`h-9 px-3 rounded-full text-sm font-bold transition-colors ${subShift === t ? 'bg-white text-black' : 'bg-white/10 text-white hover:bg-white/20'}`}>
                                    {shiftLabel(t)}
                                  </button>
                                ))}
                              </div>
                            </>)}
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-4 leading-snug">What each server offers differs. Your choice carries on to the next episode.</p>
                  </div>
                )}
                {!playingTrailer && ((trackReach && showLangs && !hasLanguages(choices)) || (appControls && showChoices && !(choices && choices.quality.length > 1))) && (
                  <div role="dialog" data-tv-layer aria-label={showLangs ? 'Audio and subtitles' : 'Quality'}
                    className={`absolute ${fsActive ? 'top-full mt-1' : 'bottom-full mb-2'} right-2 z-50 w-[min(22rem,calc(100vw-1rem))] bg-zinc-950/95 rounded-xl border border-white/15 shadow-2xl p-4`}>
                    <button type="button" data-tv-close className="sr-only" tabIndex={-1} aria-label="Close" onClick={() => { setShowLangs(false); setShowChoices(false); backToBar('quality'); }} />
                    <p className="text-sm font-bold text-white mb-1">{showLangs ? 'No subtitles offered' : 'No other sizes offered'}</p>
                    <p className="text-xs text-zinc-400 leading-snug mb-3">{showLangs
                      ? (videoLoaded ? 'This server offers no subtitles or other languages for this title. Another server may.' : 'The choices appear once the film starts.')
                      : (videoLoaded ? `This server offers this title at one picture size${choices?.real ? ` (${honestQuality(choices).label.replace('Auto · ', '')} now)` : ''}. Another server may offer more.` : 'The choices appear once the film starts.')}</p>
                    {videoLoaded && dynamicServers.length > 1 && (
                      <button onClick={() => { setShowLangs(false); setShowChoices(false); pickServer((selectedServer + 1) % dynamicServers.length); }}
                        className="h-9 px-4 rounded-full bg-white text-black text-sm font-bold active:scale-95">
                        Try {(dynamicServers[(selectedServer + 1) % dynamicServers.length]?.name || 'the next server').split(' · ')[0]}
                      </button>
                    )}
                  </div>
                )}
                {!playingTrailer && showChoices && choices && choices.quality.length > 1 && (
                  <div className={`absolute ${fsActive ? 'top-full mt-1' : 'bottom-full mb-2'} right-2 z-50 w-56 max-h-[60vh] overflow-y-auto bg-zinc-950/95 rounded-xl border border-white/15 shadow-2xl p-2 animate-in fade-in duration-150`}>
                    {([['Quality', Gauge, choices.quality, choices.qualityOn, choices.pickQuality]] as const).map(([title, Icon, items, on, pick]) => items.length > 1 && (
                      <div key={title}>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-2 pt-1 pb-2 flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" /> {title}</p>
                        {items.map((c) => (
                          <button key={c.id} onClick={() => { pick(c.id); setShowChoices(false); }} className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold flex items-center justify-between transition-colors ${c.id === on ? 'bg-amber-500 text-amber-950' : 'text-white hover:bg-white/10'}`}>
                            {c.label} {c.id === on && <Check className="w-4 h-4" />}
                          </button>
                        ))}
                        {/* The picture's real size, and a plain word when it is under what was chosen. */}
                        {honestQuality(choices).note && <p className="text-xs text-amber-200/90 px-2 pt-2 pb-1 leading-snug">{honestQuality(choices).note}</p>}
                      </div>
                    ))}
                  </div>
                )}
                {!playingTrailer && showAudioMenu && (
                    <div className={`absolute ${fsActive ? 'top-full mt-1' : 'bottom-full mb-2'} right-2 z-50 w-56 bg-zinc-950/95 backdrop-blur rounded-xl border border-white/15 shadow-2xl p-2 animate-in fade-in slide-in-from-top-2 duration-200`}>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-2 pt-1 pb-2 flex items-center gap-1.5"><Waves className="w-3.5 h-3.5" /> Audio Enhancement</p>
                      {AUDIO_PRESETS.map(p => (
                        <button key={p.key} onClick={() => applyAudioPreset(p.key)} data-tv-focusable className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold flex items-center justify-between transition-colors ${eqPreset === p.key ? 'bg-amber-500 text-amber-950' : 'text-white hover:bg-white/10'}`}>
                          {p.label} {eqPreset === p.key && <Check className="w-4 h-4"/>}
                        </button>
                      ))}
                      <p className="text-[10px] text-zinc-500 px-2 pt-2 leading-snug">Enhances all app audio: movies, music &amp; podcasts.</p>
                    </div>
                )}
              </div>
            </div>
          ) : (
            <div className="relative w-full aspect-[4/5] sm:aspect-video md:aspect-[2.2/1] bg-black overflow-hidden">
              <>
                <img decoding="async" src={getImageUrl(details.poster_path || details.backdrop_path, 'w780')} alt="" className="sm:hidden w-full h-full object-cover object-top opacity-90" />
                <img decoding="async" src={getImageUrl(details.backdrop_path, 'original')} alt="" className="hidden sm:block w-full h-full object-cover opacity-80" />
                {heroTrailerKey && (
                  // Covers the picture, as the picture does: wider than a phone's tall frame, cut at the sides.
                  <TrailerFrame key={heroTrailerKey} videoKey={heroTrailerKey} sound={heroSound} title={`${details.title || details.name || ''} trailer`}
                    onPlaying={() => setHeroPlayingKey(heroTrailerKey)} onMutedFallback={() => setHeroSound(false)}
                    className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[118%] aspect-video min-w-[118%] transition-opacity duration-700 ${heroPlayingKey === heroTrailerKey ? 'opacity-100' : 'opacity-0'}`} />
                )}
                {heroTrailerKey && heroPlayingKey === heroTrailerKey && (
                  <button type="button" onClick={() => setHeroSound((s) => !s)} aria-label={heroSound ? 'Mute trailer' : 'Turn trailer sound on'}
                    className="absolute top-4 right-16 z-20 grid place-items-center w-10 h-10 rounded-full ring-1 ring-white/40 bg-black/50 text-white hover:bg-black/70">
                    {heroSound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                )}
                {/* Tint drawn from the artwork itself, so every title feels
                    like its own page instead of the same grey chrome. Fades in
                    only once the colour resolves, and stays absent entirely if
                    the image can't be read — no flash of arbitrary colour. */}
                {headerTint && (
                  <div
                    className="absolute inset-0 pointer-events-none transition-opacity duration-700"
                    style={{
                      // Single hue fading upward. (An alpha suffix cannot be
                      // appended to an hsl() string — the gradient's own
                      // transparent stop does the fade.)
                      background: `linear-gradient(to top, ${headerTint} 0%, transparent 70%)`,
                      opacity: 0.85,
                    }}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/40 md:via-zinc-950/20 to-transparent" />
                <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/80 via-zinc-950/40 md:via-transparent to-transparent" />
  
                <div className="absolute bottom-5 left-5 md:bottom-10 md:left-10 pr-10 flex flex-col gap-3 z-10 w-full max-w-2xl">
                  <TitleLogo id={details.id} type={currentMediaType === 'tv' ? 'tv' : 'movie'} title={details.title || details.name || ''}
                    textClassName="text-3xl md:text-5xl lg:text-6xl font-display font-extrabold text-white tracking-tight leading-none drop-shadow-2xl"
                    imgClassName="max-h-[84px] md:max-h-[130px] max-w-[80%] md:max-w-[440px]" />
                  {/* The facts someone decides on, on the picture. */}
                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-sm font-semibold text-zinc-200">
                    {details.vote_average ? <span className="flex items-center gap-1 text-amber-300 font-bold"><Star className="w-3.5 h-3.5 fill-current" />{details.vote_average.toFixed(1)}</span> : null}
                    <span>{(details.release_date || details.first_air_date)?.slice(0, 4)}</span>
                    {details.seasons
                      ? <span>{details.seasons.filter((s) => s.season_number > 0).length} {details.seasons.filter((s) => s.season_number > 0).length === 1 ? 'Season' : 'Seasons'}</span>
                      : details.runtime ? <span>{Math.floor(details.runtime / 60) ? `${Math.floor(details.runtime / 60)} h ` : ''}{details.runtime % 60} min</span> : null}
                    {certificationOf(details) && <span className="px-1.5 border border-zinc-400/70 rounded text-xs leading-5">{certificationOf(details)}</span>}
                    {details.genres?.length ? <span className="hidden sm:inline text-zinc-300 font-medium">{details.genres.slice(0, 3).map((g) => g.name).join(' · ')}</span> : null}
                  </div>
                  <div className="flex gap-2.5 items-center flex-wrap mt-1">
                    {comingOn(details) ? (
                      <span role="status" className="lux-btn px-7 md:px-9 py-2.5 md:py-3 font-bold flex items-center gap-2 text-sm md:text-base whitespace-nowrap opacity-90 cursor-default">
                        <CalendarClock className="w-5 h-5 md:w-6 md:h-6" /> Coming {comingOn(details)}
                      </span>
                    ) : (
                    <button data-tv-autofocus onClick={() => { setIsPlaying(true); }} className="lux-btn px-7 md:px-9 py-2.5 md:py-3 font-bold flex items-center gap-2 hover:bg-white/80 transition-colors shadow-lg text-sm md:text-base whitespace-nowrap">
                      <Play className="w-5 h-5 md:w-6 md:h-6 fill-current"/>
                      {startAtNow ? 'Resume' : 'Play'}{currentMediaType === 'tv' ? ` S${selectedSeason} E${selectedEpisode}` : ''}
                    </button>
                    )}
                    {trailer && (
                      <button onClick={() => setPlayingTrailer(trailer.key)} className="px-6 md:px-8 py-2 md:py-3 bg-zinc-900/90 text-white font-semibold rounded flex items-center gap-2 hover:bg-zinc-800 transition-colors border border-zinc-600/60 shadow-lg text-sm md:text-base whitespace-nowrap">
                        <Play className="w-5 h-5 md:w-6 md:h-6 fill-current text-white"/> Trailer
                      </button>
                    )}
                    <button onClick={() => toggleMyList(details)} className="w-10 h-10 md:w-12 md:h-12 flex items-center justify-center border border-zinc-600/60 bg-zinc-900/90 text-white rounded-full hover:bg-white/10 hover:border-white transition-colors shadow-lg shrink-0" title="My List" aria-label="My List">
                      {isInMyList(details.id) ? <Check className="w-5 h-5 md:w-6 md:h-6"/> : <Plus className="w-5 h-5 md:w-6 md:h-6"/>}
                    </button>
                    {/* Lost interest: off Jump back in, finished or not (owner, 2026-11-12). */}
                    {progress.some((p) => p.mediaId === details.id) && (
                      <button onClick={() => removeProgress(details.id)} title="Remove from Jump back in" aria-label="Remove from Jump back in"
                        className="h-10 md:h-12 px-4 flex items-center gap-1.5 border border-zinc-600/60 bg-zinc-900/90 text-white text-sm font-semibold rounded-full hover:bg-white/10 hover:border-white transition-colors shadow-lg shrink-0 whitespace-nowrap">
                        <X className="w-4 h-4 md:w-5 md:h-5" /> <span className="hidden sm:inline">Remove from Jump back in</span><span className="sm:hidden">Remove</span>
                      </button>
                    )}
                    <button onClick={() => setRating(rating === 'up' ? null : 'up')} className={`w-10 h-10 md:w-12 md:h-12 flex items-center justify-center border border-zinc-600/60 bg-zinc-900/90 rounded-full transition-colors shadow-lg shrink-0 ${rating === 'up' ? 'text-green-400 bg-zinc-800 border-green-500/50' : 'text-white hover:bg-white/10 hover:border-white'}`} title="Like" aria-label="Like">
                      <ThumbsUp className="w-4 h-4 md:w-5 md:h-5"/>
                    </button>
                    <button onClick={() => setRating(rating === 'down' ? null : 'down')} className={`w-10 h-10 md:w-12 md:h-12 flex items-center justify-center border border-zinc-600/60 bg-zinc-900/90 rounded-full transition-colors shadow-lg shrink-0 ${rating === 'down' ? 'text-red-400 bg-zinc-800 border-red-500/50' : 'text-white hover:bg-white/10 hover:border-white'}`} title="Not for me" aria-label="Not for me">
                      <ThumbsDown className="w-4 h-4 md:w-5 md:h-5"/>
                    </button>
                    <button onClick={handleOpenDownload} title="Download" aria-label="Download"
                      className="w-10 h-10 md:w-12 md:h-12 flex items-center justify-center border border-zinc-600/60 bg-zinc-900/90 text-white rounded-full hover:bg-zinc-800 transition-colors">
                      <Download className="w-4 h-4 md:w-5 md:h-5" />
                    </button>
                  </div>
                </div>
              </>
            </div>
          )}

            <div className="p-8 md:p-10 pb-16">
              {/* Pick-a-server-before-you-play. Shown for BOTH movies and series
                  (the old prominent picker was movies-only, and the series one
                  was a small dropdown that appeared only after playback began).
                  Chips are far more discoverable than a <select> on TV + touch,
                  and the choice is made here, before Play is ever pressed. */}
              <div className="flex flex-col lg:flex-row gap-10">
                <div className="lg:w-2/3 space-y-5">
                  {details.tagline && <p className="text-lg italic text-zinc-300">{details.tagline}</p>}
                  <p className="text-white text-base leading-relaxed font-medium">{details.overview}</p>
                </div>
                <div className="lg:w-1/3 text-sm space-y-4">
                  {details.credits?.cast?.length ? <p className="text-white"><span className="text-zinc-500">Starring: </span>{details.credits.cast.slice(0, 4).map((c) => c.name).join(', ')}</p> : null}
                  <p className="text-white sm:hidden"><span className="text-zinc-500">Genres: </span>{details.genres?.slice(0, 3).map(g => g.name).join(', ')}</p>
                  {details.credits?.crew?.find(c => c.job === 'Director')?.name && <p className="text-white"><span className="text-zinc-500">Director: </span>{details.credits.crew.find(c => c.job === 'Director')!.name}</p>}
                </div>
              </div>

              {/* The best server is already chosen, and moves on by itself if one fails:
                  the choice stays one tap away instead of opening the page. */}
              <div className="mt-8">
                <button onClick={() => setPlaybackOpen((o) => !o)} data-tv-focusable aria-expanded={playbackOpen}
                  className="inline-flex items-center gap-2 max-w-full px-4 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-sm text-zinc-300 transition-colors">
                  <Server className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="truncate">Playing on <b className="text-white font-semibold">{(dynamicServers[selectedServer]?.name || 'the best server').split(' · ')[0]}</b></span>
                  <span className="font-semibold text-amber-300 shrink-0">Change server</span>
                  <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${playbackOpen ? 'rotate-180' : ''}`} />
                </button>
                {playbackOpen && (
                  <div className="mt-4 p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                    <div className="mb-4">
                  {(() => {
                    const ep = currentMediaType === 'tv' ? playingSeasonDetails?.episodes?.find((x) => x.episode_number === selectedEpisode) : null;
                    const minutes = (currentMediaType === 'tv' ? (ep?.runtime || details.episode_run_time?.[0]) : details.runtime) || 0;
                    const est = estimateText(minutes, dataSaver, canCapVideo(), picture);
                    if (!est) return null;
                    return (
                      <p className="text-xs text-zinc-300 flex items-center gap-2 flex-wrap" title="An estimate: the player picks the quality to suit your connection">
                        <Gauge className="w-3.5 h-3.5 text-zinc-400" />
                        <span>{est} for {minutes} min</span>
                        <button onClick={() => { setDataSaverOn(!dataSaver); haptics.tap(); }} data-tv-focusable
                          className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold transition-colors ${dataSaver ? 'border-emerald-500/60 text-emerald-400 bg-emerald-500/10' : 'border-zinc-600 text-zinc-300 hover:text-white'}`}>
                          Data Saver {dataSaver ? 'on' : 'off'}
                        </button>
                      </p>
                    );
                  })()}
                    </div>
              <div>
                <div className="flex items-center gap-2 mb-3 flex-wrap">
                  <Server className="w-4 h-4 text-amber-400 shrink-0" />
                  <h4 className="text-white font-bold text-sm">{'Choose your server'}</h4>
                  <span className="text-xs text-zinc-500">Pick one before you play, and switch anytime if a title won't load</span>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar snap-x">
                  {dynamicServers.map((server, idx) => (
                    <button key={server.id} onClick={() => pickServer(idx)} data-tv-focusable
                      aria-pressed={selectedServer === idx}
                      className={`shrink-0 snap-start px-4 py-2 rounded-full text-sm font-semibold border transition-colors ${
                        selectedServer === idx
                          ? 'bg-amber-500 text-amber-950 border-amber-400'
                          : 'bg-zinc-900/80 text-zinc-300 border-zinc-700 hover:bg-zinc-800 hover:text-white'
                      }`}>
                      {server.name}
                      {crowd.good.has(server.id) && (
                        <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle" title="Played this for other viewers recently" aria-label="works for others" />
                      )}
                    </button>
                  ))}
                </div>

                {/* Ad Shield toggle — web only. On Android the native shell
                    already blocks ads, so there is no trade to offer. */}
                {nativeShell && canPlayClean() && (
                  <div className="mt-4 flex items-start gap-3 p-3 rounded-xl border border-white/10 bg-zinc-900/50">
                    <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${cleanOn ? 'text-emerald-400' : 'text-zinc-500'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white">Sahrae player {cleanOn ? 'on' : 'off'}</p>
                      <p className="text-xs text-zinc-400 leading-snug mt-0.5">
                        {cleanOn
                          ? (clean.state === 'failed'
                            ? `This server would not hand over its stream (${clean.why || 'no reason given'}), so its own player is showing, adverts and all. Another server usually works in Sahrae's player.`
                            : "No adverts, and the sharpest picture the server has. The badge on the picture shows the real quality. Turn it off to use the server's own player, for its subtitles.")
                          : "The server's own player, with its adverts and its own quality choice."}
                      </p>
                    </div>
                    <button
                      onClick={() => { const n = !cleanOn; setCleanOnState(n); setCleanOn(n); haptics.tap(); }}
                      role="switch"
                      aria-checked={cleanOn}
                      aria-label="Sahrae player"
                      data-tv-focusable
                      className={`shrink-0 w-12 h-7 rounded-full p-0.5 transition-colors ${cleanOn ? 'bg-emerald-500' : 'bg-zinc-700'}`}
                    >
                      <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${cleanOn ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>
                )}
                {shieldAppliesHere() && (
                  // A browser cannot reach inside a server's page, so its adverts
                  // and its quality choice stay. The Android app plays the stream
                  // itself, with neither.
                  <a href="https://github.com/adr1an-ma1na/sahrae-entertainment/releases/download/preview/Sahrae-release.apk" target="_blank" rel="noopener noreferrer" data-tv-focusable
                    className="mt-4 flex items-center gap-3 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 transition-colors">
                    <Download className="w-5 h-5 shrink-0 text-amber-400" />
                    <span className="text-xs text-zinc-300 leading-snug"><b className="block text-sm text-white">No adverts, sharpest picture: the Sahrae app</b>On Android phones and TVs Sahrae plays the film in its own player, without the server's adverts, at its best quality. Tap to download.</span>
                  </a>
                )}
                {shieldAppliesHere() && refusesSandbox(src) && (
                  // Saying "on" here was untrue: this server will not play
                  // with the shield, so it plays without it.
                  <div className="mt-4 flex items-start gap-3 p-3 rounded-xl border border-white/10 bg-zinc-900/50">
                    <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-zinc-500" />
                    <p className="text-xs text-zinc-400 leading-snug">
                      <span className="block text-sm font-bold text-white">Ad Shield does not work on this server</span>
                      It will not play with the shield on, so it plays without it. If an advert opens, close it and you are back here.
                    </p>
                  </div>
                )}
                {shieldAppliesHere() && !refusesSandbox(src) && (
                  <div className="mt-4 flex items-start gap-3 p-3 rounded-xl border border-white/10 bg-zinc-900/50">
                    <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${shieldOn ? 'text-emerald-400' : 'text-zinc-500'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white">
                        Ad Shield {shieldOn ? 'on' : 'off'}
                      </p>
                      <p className="text-xs text-zinc-400 leading-snug mt-0.5">
                        {shieldOn
                          ? "Blocks this player's pop-ups and tab hijacks. A few servers refuse to run with it on. If a title won't start, pick another server above, or switch the shield off for it."
                          : 'Pop-ups from the streaming provider are NOT blocked. Turn this back on unless a server needs it off.'}
                      </p>
                    </div>
                    <button
                      onClick={() => { const n = !shieldOn; setShieldOn(n); persistShield(n); haptics.tap(); }}
                      role="switch"
                      aria-checked={shieldOn}
                      aria-label="Toggle Ad Shield"
                      data-tv-focusable
                      className={`shrink-0 w-12 h-7 rounded-full p-0.5 transition-colors ${shieldOn ? 'bg-emerald-500' : 'bg-zinc-700'}`}
                    >
                      <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${shieldOn ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>
                )}
              </div>
                  </div>
                )}
              </div>
              {/* Cast first, above the episodes and suggestions (owner's request, 2026-11-14). */}
              {details.credits?.cast && details.credits.cast.length > 0 && (
                <div className="mt-12">
                  <h3 className="text-xl md:text-2xl font-display font-bold text-white tracking-tight mb-6">Cast</h3>
                  <div className="flex overflow-x-auto gap-4 pb-4 custom-scrollbar snap-x">
                    {details.credits.cast.slice(0, 15).map(actor => (
                      <div key={actor.id} tabIndex={0} data-tv-focusable aria-label={actor.character ? `${actor.name} as ${actor.character}` : actor.name} className="flex-shrink-0 w-28 md:w-32 snap-start group cursor-pointer rounded-lg">
                        <div className="aspect-[2/3] w-full rounded-lg overflow-hidden bg-zinc-800 mb-2 relative">
                          {actor.profile_path ? (
                            <img src={getImageUrl(actor.profile_path, 'w185')} alt={actor.name} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110" loading="lazy" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-zinc-900 border border-zinc-700/50">
                              <span className="text-zinc-500 text-xs">No Image</span>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-black/20 group-hover:bg-transparent transition-colors" />
                        </div>
                        <p className="text-white text-sm font-bold truncate">{actor.name}</p>
                        <p className="text-zinc-500 text-xs truncate">{actor.character}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {currentMediaType === 'tv' && (
                <div className="mt-12">
                  <div className="flex justify-between items-center mb-6">
                    <h3 className="text-xl md:text-2xl font-display font-bold text-white tracking-tight">Episodes</h3>
                  </div>
                  {(details.seasons?.filter((s) => s.season_number > 0).length || 0) > 1 && (
                    <div className="flex gap-2 overflow-x-auto scrollbar-hide -mt-2 mb-5 pb-1" role="group" aria-label="Season">
                      {details.seasons!.filter((s) => s.season_number > 0).map((s) => (
                        <button key={s.id} onClick={() => setBrowseSeason(s.season_number)} aria-pressed={browseSeason === s.season_number} data-tv-focusable className="lux-chip shrink-0">Season {s.season_number}</button>
                      ))}
                    </div>
                  )}
                  {!seasonDetails ? (
                    <div className="flex flex-col gap-0 border-t border-zinc-800">
                      {[1, 2, 3, 4, 5].map(i => (
                        <div key={i} className="flex flex-col md:flex-row items-center gap-4 py-4 md:py-6 border-b border-zinc-800 animate-pulse">
                          <div className="w-12 hidden md:block"></div>
                          <div className="w-full md:w-48 aspect-video shrink-0 bg-zinc-800 rounded"></div>
                          <div className="flex-1 w-full space-y-3">
                            <div className="h-5 bg-zinc-800 rounded w-1/3"></div>
                            <div className="h-4 bg-zinc-800 rounded w-full"></div>
                            <div className="h-4 bg-zinc-800 rounded w-5/6"></div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : seasonDetails?.episodes && seasonDetails.episodes.length > 0 ? (
                    <div className="flex flex-col gap-0 border-t border-zinc-800">
                      {seasonDetails.episodes.map(episode => (
                        <div key={episode.id} role="button" tabIndex={0} data-tv-focusable onClick={() => { setSelectedSeason(browseSeason); setSelectedEpisode(episode.episode_number); setIsPlaying(true); toPictureTop(); }} onKeyDown={(e) => { if (e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }} className={`flex flex-col md:flex-row items-center gap-4 py-4 md:py-6 border-b border-zinc-800 cursor-pointer hover:bg-zinc-800/50 transition-colors group ${browseSeason === selectedSeason && selectedEpisode === episode.episode_number && isPlaying ? 'bg-zinc-800/30' : ''}`}>
                          <div className="text-4xl font-light text-zinc-500 w-12 text-center shrink-0 hidden md:block opacity-60">
                            {episode.episode_number}
                          </div>
                          <div className="w-full md:w-48 aspect-video shrink-0 relative rounded overflow-hidden bg-zinc-800">
                            {episode.still_path ? <img loading="lazy" decoding="async" src={getImageUrl(episode.still_path)} className="w-full h-full object-cover" /> : <div className="absolute inset-0 flex items-center justify-center opacity-50"><Play className="w-8 h-8 text-white"/></div>}
                            <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-black/40 transition-opacity"><Play className="w-8 h-8 text-white fill-current shadow-lg drop-shadow"/></div>
                          </div>
                          <div className="flex-1 min-w-0 md:pr-4">
                            <div className="flex justify-between items-start mb-1">
                              <h4 className="text-base font-bold text-white line-clamp-1">
                                {resumeAt.at > 0 && resumeAt.s === browseSeason && resumeAt.e === episode.episode_number && <span className="mr-2 align-middle text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-400 text-amber-950">Continue</span>}
                                <span className="md:hidden">{episode.episode_number}. </span>{episode.name}
                              </h4>
                              <span className="text-sm font-bold text-white shrink-0 ml-4 flex items-center gap-2">
                                {seasonPlayable.has(episode.episode_number) && (
                                  <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400" title="Someone watched this episode here in the last 48 hours">Plays</span>
                                )}
                                {episode.runtime ? `${episode.runtime}m` : ''}
                              </span>
                            </div>
                            <p className="text-sm text-zinc-400 line-clamp-3 md:line-clamp-2 leading-snug w-11/12">{episode.overview || 'No description available for this episode.'}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-zinc-500 py-10 text-center font-semibold">Episodes currently unavailable for this season.</div>
                  )}
                </div>
              )}

              {/* Its music, in Sauti (SoundtrackCard): shown only when the catalogue has its own soundtrack. */}
              {currentMediaId && currentMediaType && (
                <SoundtrackCard id={currentMediaId} type={currentMediaType} title={details.title || details.name || ''}
                  year={Number((details.release_date || details.first_air_date || '').slice(0, 4)) || 0} />
              )}

              {similar.length > 0 && (
                <div className="mt-12">
                  <h3 className="text-xl md:text-2xl font-display font-bold text-white tracking-tight mb-6">More Like This</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {similar.slice(0, 9).map(item => (
                      <div key={item.id} role="button" tabIndex={0} data-tv-focusable onClick={() => { setDetails(null); setSimilar([]); setCurrentMediaId(item.id); setCurrentMediaType(item.media_type || currentMediaType); setSelectedSeason(1); setSelectedEpisode(1); document.getElementById('player-modal-container')?.scrollTo({top: 0}); }}
                        className="cursor-pointer group relative rounded overflow-hidden bg-zinc-800 transition-transform duration-300 hover:scale-[1.03] shadow-lg">
                        <div className="relative w-full aspect-[16/9]">
                          <img src={getImageUrl(item.backdrop_path || item.poster_path)} className="w-full h-full object-cover" loading="lazy" />
                          <div className="absolute inset-0 bg-black/10 group-hover:bg-transparent transition-colors" />
                        </div>
                        <div className="p-4">
                          <div className="flex justify-between items-start mb-2">
                            <p className="text-white font-bold text-sm leading-tight">{item.title || item.name}</p>
                            {item.vote_average ? <span className="ml-2 shrink-0 flex items-center gap-0.5 text-xs font-bold text-amber-300"><Star className="w-3 h-3 fill-current" />{item.vote_average.toFixed(1)}</span> : null}
                          </div>
                          <p className="text-xs text-zinc-400 line-clamp-3">{item.overview}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {videos.filter(v => v.type === 'Trailer' || v.type === 'Teaser' || v.type === 'Clip').length > 0 && (
                <div className="mt-12">
                  <h3 className="text-xl md:text-2xl font-display font-bold text-white tracking-tight mb-6">Trailers & Extras</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {videos.filter(v => v.type === 'Trailer' || v.type === 'Teaser' || v.type === 'Clip').slice(0, 6).map(v => (
                      <div key={v.id} role="button" tabIndex={0} data-tv-focusable aria-label={`Play ${v.name}`} onClick={() => { setPlayingTrailer(v.key); toPictureTop(); }} className="cursor-pointer group relative rounded overflow-hidden aspect-video bg-zinc-800">
                         <img loading="lazy" decoding="async" src={`https://img.youtube.com/vi/${v.key}/maxresdefault.jpg`} onError={(e) => { e.currentTarget.src = `https://img.youtube.com/vi/${v.key}/hqdefault.jpg`; e.currentTarget.onerror = null; }} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 opacity-80 group-hover:opacity-100" />
                         <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-black/40 transition-all"><Play className="w-12 h-12 text-white fill-current shadow-lg drop-shadow"/></div>
                         <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/80 to-transparent">
                           <p className="text-white text-sm font-bold line-clamp-1">{v.name}</p>
                         </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}


            </div>
          </div>
        </div>
        {showDownload && downloadUrl && (
          <MovieDownloadModal
            url={downloadUrl}
            title={(details?.title || details?.name || 'Title') + (currentMediaType === 'tv' ? ` · S${selectedSeason} E${selectedEpisode}` : '')}
            onClose={() => setShowDownload(false)}
          />
        )}
    </>
  );
}
