import { Track } from './ytmusic';

/**
 * Podcast follows + per-episode progress (Spotify-style), persisted locally.
 * Positions are stored in MILLISECONDS. The store is keyed by episodeId; state
 * (unplayed / in_progress / played) is DERIVED, never set blindly. A backend can
 * later replace the localStorage layer (last-write-wins on updatedAt).
 */
const FOLLOW_KEY = 'sahrae.podcast.follows.v1';
const PROGRESS_KEY = 'sahrae.podcast.progress.v2';
const COMPLETION_TAIL_MS = 30_000;   // within last 30s = finished
const COMPLETION_RATIO = 0.95;       // or ≥95% watched

export type PodState = 'unplayed' | 'in_progress' | 'played';
export interface EpisodeProgress {
  episodeId: string;
  track: Track;
  positionMs: number;
  durationMs: number;
  state: PodState;
  completed: boolean;
  lastPlayedAt: number;
  updatedAt: number;
}

function read<T>(k: string, fb: T): T { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : fb; } catch { return fb; } }
function write(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

// ── Follows ──
export function getFollows(): Track[] { return read<Track[]>(FOLLOW_KEY, []); }
export function isFollowed(id: string): boolean { return getFollows().some((t) => t.id === id); }
export function toggleFollow(t: Track): Track[] {
  const f = getFollows();
  const next = f.some((x) => x.id === t.id) ? f.filter((x) => x.id !== t.id) : [t, ...f];
  write(FOLLOW_KEY, next);
  return next;
}

// ── New-episode "seen" markers (powers the blue-dot badge on Your Shows) ──
const SEEN_KEY = 'sahrae.podcast.seen.v1';
export function getSeen(): Record<string, number> { return read<Record<string, number>>(SEEN_KEY, {}); }
/** Record the newest-episode timestamp the user has seen for a show (clears its dot). */
export function markShowSeen(showId: string, latestMs: number): void {
  if (!showId) return;
  const s = getSeen(); s[showId] = Math.max(s[showId] || 0, latestMs || 0); write(SEEN_KEY, s);
}

// ── Progress ──
function allProgress(): Record<string, EpisodeProgress> { return read<Record<string, EpisodeProgress>>(PROGRESS_KEY, {}); }
function isComplete(posMs: number, durMs: number): boolean {
  return durMs > 0 && (posMs >= durMs - COMPLETION_TAIL_MS || posMs / durMs >= COMPLETION_RATIO);
}
function deriveState(posMs: number, durMs: number, completed: boolean): PodState {
  if (completed) return 'played';
  if (posMs <= 0) return 'unplayed';
  if (isComplete(posMs, durMs)) return 'played';
  return 'in_progress';
}

export function savePodcastProgress(track: Track, positionMs: number, durationMs: number): void {
  if (!track) return;
  const m = allProgress();
  const prev = m[track.id];
  // Played stays played, unless it is being heard again from well before the end.
  const again = !!prev?.completed && durationMs > 0 && positionMs < durationMs * 0.5;
  const completed = (!!prev?.completed && !again) || isComplete(positionMs, durationMs);
  m[track.id] = {
    episodeId: track.id, track, positionMs, durationMs, completed,
    state: deriveState(positionMs, durationMs, completed),
    lastPlayedAt: Date.now(), updatedAt: Date.now(),
  };
  write(PROGRESS_KEY, m);
  announce();
}

/** Every saved place is announced, so Continue listening is current without a reload. */
export const PODCAST_PROGRESS_EVENT = 'sahrae:podcast-progress';
function announce() { try { window.dispatchEvent(new Event(PODCAST_PROGRESS_EVENT)); } catch { /* not in a browser */ } }

export function getProgress(id: string): EpisodeProgress | undefined { return allProgress()[id]; }
/** Batched lookup for rendering a whole show's badges in one read. */
export function getMany(ids: string[]): Record<string, EpisodeProgress> {
  const m = allProgress(); const out: Record<string, EpisodeProgress> = {};
  for (const id of ids) if (m[id]) out[id] = m[id];
  return out;
}
/** Continue Listening — in-progress episodes, most recent first. */
export function listInProgress(limit = 20): EpisodeProgress[] {
  return Object.values(allProgress()).filter((p) => p.state === 'in_progress').sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, limit);
}

export function markPlayed(track: Track): void {
  const m = allProgress();
  const dur = m[track.id]?.durationMs || (track.duration ? track.duration * 1000 : 0);
  m[track.id] = { episodeId: track.id, track, positionMs: dur, durationMs: dur, completed: true, state: 'played', lastPlayedAt: Date.now(), updatedAt: Date.now() };
  write(PROGRESS_KEY, m);
  announce();
}
export function markUnplayed(id: string): void {
  const m = allProgress(); delete m[id]; write(PROGRESS_KEY, m); announce();
}
