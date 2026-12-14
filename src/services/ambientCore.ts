/**
 * The TV's resting screen while music plays (components/AmbientMusic.tsx).
 *
 * Owner, 2026-12-10, showing Spotify's TV screen (the cover and the title on a
 * plain grey card): "create something like this that employs the artwork in the
 * background and it is something translucent ... much more premium". Ours: the
 * cover washed across the whole screen, softly out of focus and slowly moving,
 * its colour glowing behind a large sharp cover, the title, the artist, how far
 * along it is, what comes next and the time. The picture wanders a little every
 * forty seconds, so a still frame never marks an OLED or plasma panel.
 *
 * Pure, so it is testable alone (ambient-check.mjs).
 */

/**
 * While music plays on a TV the screen is kept awake (owner, 2026-12-14: on the TV
 * songs stopped after half a minute or so; a TV box's own sleep or screensaver had
 * taken over, which pauses the app). The resting screen is Sahrae's own instead.
 */
export const keepAwake = (s: { tv: boolean; playing: boolean }): boolean => s.tv && s.playing;

/** No remote press for this long while music plays: the resting screen comes up. */
export const AMBIENT_IDLE_MS = 30_000;
/** How often the picture moves to its next place (burn-in). */
export const DRIFT_MS = 40_000;

export interface AmbientInputs {
  /** On a television (the resting screen is for a screen across the room). */
  tv: boolean;
  /** Something is loaded in the music player. */
  hasTrack: boolean;
  playing: boolean;
  /** A film, a match, the remote's pointer or the music video is on screen, or the app is hidden. */
  covered: boolean;
  /** Since the last press, touch or pointer move. */
  idleMs: number;
  /** On the Music screen (owner, 2026-12-14: the resting screen is for music, on the music section only). */
  onMusic: boolean;
}

/** The Music screen's address. */
export const isMusicRoute = (hash: string): boolean => /^#\/music(?:[/?]|$)/.test(hash || '');

/** Whether the resting screen should come up now. */
export function ambientDue(s: AmbientInputs): boolean {
  return s.tv && s.hasTrack && s.playing && s.onMusic && !s.covered && s.idleMs >= AMBIENT_IDLE_MS;
}

/** Keys that only steer the music pass through without waking the screen. */
const PASS = new Set([
  'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaTrackNext', 'MediaTrackPrevious', 'MediaStop',
  'AudioVolumeUp', 'AudioVolumeDown', 'AudioVolumeMute',
]);
export const wakesAmbient = (key: string): boolean => !PASS.has(key);

/** Where the picture rests in turn, as offsets in vw / vh from its centre place. */
export const SPOTS: readonly { x: number; y: number }[] = [
  { x: 0, y: 0 }, { x: 5, y: -4 }, { x: -4, y: 5 }, { x: 4, y: 4 }, { x: -5, y: -3 },
];
export const spotAt = (n: number) => SPOTS[((n % SPOTS.length) + SPOTS.length) % SPOTS.length];

/**
 * A small copy of a cover, for the wash behind everything. Drawn large, a small
 * picture is already soft, so a TV box blurs it cheaply (or not at all on a weak one).
 * Deezer, YouTube and Google covers have a smaller size at a known address; any
 * other cover is used as it is.
 */
export function softArt(url?: string | null): string | undefined {
  if (!url) return undefined;
  const dz = url.replace(/\/\d{2,4}x\d{2,4}-(\d{6}-\d+-\d+-\d+\.(?:jpg|jpeg|png))$/i, '/120x120-$1');
  if (dz !== url) return dz;
  const yt = url.replace(/\/(?:maxresdefault|sddefault|hqdefault|hq720)\.jpg/i, '/mqdefault.jpg');
  if (yt !== url) return yt;
  return url.replace(/=w\d+-h\d+(-[a-z0-9-]+)?$/i, '=w120-h120$1');
}

/** 3:07, 1:02:09. */
export function clockOf(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

/** Share of the song played, 0 to 1. */
export const shareOf = (at: number, duration: number): number =>
  duration > 0 && Number.isFinite(at) ? Math.min(1, Math.max(0, at / duration)) : 0;

/** The time of day, 21:42. */
export const timeOfDay = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
