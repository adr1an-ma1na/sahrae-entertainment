/**
 * The poster's hover preview, as on Netflix (owner, 2026-12-10: "when one hovers a
 * poster for more than two seconds ... we see the trailer, ensure it is how Netflix
 * works"). Pure parts, tested in hover-check.mjs; the card is components/HoverPreview.
 *
 * As on Netflix: resting the mouse on a poster grows it, after a moment, into a
 * larger card with the picture, the title, what it is and Play / My List; the
 * trailer then starts in the card, muted, and the card goes when the mouse leaves.
 */

/** The poster grows into the card after the mouse has rested this long (Netflix: about half a second). */
export const OPEN_MS = 600;
/** The trailer starts this long after the mouse came to rest (owner: "more than two seconds"). */
export const TRAILER_MS = 2000;
/** Leaving the poster for the card, or the card for the poster, is not leaving. */
export const LEAVE_GRACE_MS = 140;

/** Where previews are offered: a mouse that hovers, never a TV (its own preview) or a touch screen. */
export function previewAllowed(o: { tv: boolean; hover: boolean }): boolean {
  return !o.tv && o.hover;
}

/**
 * Whether the trailer plays in the card. Not on Data Saver (a trailer is video),
 * not when less motion is asked for, and not on weak graphics (two cores or 2 GB:
 * a video and a growing card stutter there). The card itself still shows.
 */
export function trailerAllowed(o: { dataSaver: boolean; reduceMotion: boolean; lowGfx: boolean }): boolean {
  return !o.dataSaver && !o.reduceMotion && !o.lowGfx;
}

export interface Video { key: string; site: string; type: string; iso_639_1?: string | null }

/** The trailer to play: an English YouTube trailer, any trailer, then a teaser. */
export function pickTrailer(videos: Video[] | undefined | null): string | null {
  const yt = (videos || []).filter((v) => v && v.site === 'YouTube' && v.key);
  const v = yt.find((x) => x.type === 'Trailer' && x.iso_639_1 === 'en')
    || yt.find((x) => x.type === 'Trailer')
    || yt.find((x) => x.type === 'Teaser');
  return v ? v.key : null;
}

/**
 * The trailer's address: with sound unless asked otherwise (owner, 2026-12-10:
 * "ensure the sound is always on, not on mute"), no controls, looping, no
 * captions, no related videos.
 */
export function trailerSrc(key: string, sound = true): string {
  const k = encodeURIComponent(key);
  return `https://www.youtube-nocookie.com/embed/${k}?autoplay=1&mute=${sound ? 0 : 1}&controls=0&disablekb=1&fs=0&loop=1&playlist=${k}`
    + '&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&cc_load_policy=0&enablejsapi=1';
}

export interface Rect { left: number; top: number; width: number; height: number }

/** The card's width for a poster this wide: about three times the poster, within limits. */
export function cardWidth(posterW: number, viewportW: number): number {
  // Bigger than Netflix's own (owner, 2026-12-10: "can we make it bigger").
  return Math.round(Math.min(600, Math.max(420, posterW * 3.2), viewportW - 32));
}

/** Room for the title, what it is and the buttons, under the 16:9 picture. */
export const INFO_H = 150;

/**
 * Where the card sits: centred on the poster, its picture over the poster's middle,
 * and moved in from the edges of the page area (16 px; `area` leaves out a sidebar),
 * as Netflix's cards at the ends of a row grow inward. `origin` is where it grows
 * from (the poster's centre).
 */
export function placeCard(poster: Rect, vw: number, vh: number, area: { left: number; right: number } = { left: 0, right: vw }): { left: number; top: number; width: number; height: number; originX: number; originY: number } {
  const lo = Math.max(0, area.left) + 16, hi = Math.min(vw, area.right) - 16;
  const width = Math.min(cardWidth(poster.width, vw), Math.max(200, hi - lo));
  const height = Math.round((width * 9) / 16) + INFO_H;
  const cx = poster.left + poster.width / 2, cy = poster.top + poster.height / 2;
  const left = Math.round(Math.min(Math.max(lo, cx - width / 2), Math.max(lo, hi - width)));
  const top = Math.round(Math.min(Math.max(8, cy - ((width * 9) / 16) * 0.7), Math.max(8, vh - 8 - height)));
  return { left, top, width, height, originX: Math.round(cx - left), originY: Math.round(cy - top) };
}

/** A YouTube player's message saying it is playing (playerState 1), from its JS API. */
export function isPlayingMessage(data: unknown): boolean {
  let d = data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return false; } }
  if (!d || typeof d !== 'object') return false;
  const o = d as { event?: string; info?: { playerState?: number } | number };
  if (o.event === 'onStateChange') return o.info === 1;
  if (o.event === 'infoDelivery' && o.info && typeof o.info === 'object') return o.info.playerState === 1;
  return false;
}
