/**
 * Captions stay off on every YouTube picture Sahrae shows (owner, 2026-12-09:
 * "captions always off ... it's very distracting"): trailers, music videos,
 * Flow, video cards, podcasts. Live TV keeps its own CC button for anyone who
 * wants them.
 *
 * cc_load_policy=0 in the address is not enough: YouTube turns captions on
 * anyway when the viewer's Google account or device asks for them. So once the
 * player is up it is also told, through its API, to drop the captions track
 * and unload the module, a few times over the first seconds because the
 * player only listens once it is ready.
 */
export const NO_CC = 'cc_load_policy=0';

const send = (frame: HTMLIFrameElement | null | undefined, func: string, args: unknown[] = []) => {
  try { frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*'); } catch { /* gone */ }
};

/** Drop the captions now (the frame must carry enablejsapi=1). */
export function captionsOff(frame: HTMLIFrameElement | null | undefined): void {
  send(frame, 'setOption', ['captions', 'track', {}]);
  send(frame, 'unloadModule', ['captions']);
  send(frame, 'unloadModule', ['cc']);
}

export const CAPTION_RETRIES = [300, 1000, 2500, 5000, 9000, 15000];

/** For a frame's onLoad: say hello to the player, then keep the captions off as it starts. */
export function keepCaptionsOff(frame: HTMLIFrameElement | null | undefined): void {
  if (!frame) return;
  try { frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch { /* gone */ }
  CAPTION_RETRIES.forEach((ms) => window.setTimeout(() => { if (frame.isConnected) captionsOff(frame); }, ms));
}
