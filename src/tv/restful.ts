/**
 * Building a shelf takes a TV's processor a tenth of a second or more. Done while the remote
 * is moving it is a stutter; done a moment after it stops nobody sees it. Work that can wait
 * queues here (LazyShelf, the remote's own list of controls) and is done one piece at a time
 * in the pauses between presses. On anything without a remote it runs at once.
 */
/** Longer than the gap between presses of someone walking along a row, so it is a real pause. */
export const REST_MS = 420;
/** Never longer than this, or a row reached by holding the button down would stay empty. */
export const LONGEST_MS = 2200;
/** Between two pieces, so a press that comes is answered before the next one starts. */
const GAP_MS = 130;

let lastKey = 0;
export const noteRemote = (now = performance.now()) => { lastKey = now; };

/** How long to wait from now: 0 once the remote has rested, or has been moving too long to wait for. */
export function restLeft(now: number, last: number, askedAt: number): number {
  if (!last || now - askedAt >= LONGEST_MS) return 0;
  return Math.max(0, Math.min(REST_MS - (now - last), LONGEST_MS - (now - askedAt)));
}

interface Piece { run: () => void; asked: number }
const queue: Piece[] = [];
let timer = 0;
function turn(): void {
  timer = 0;
  const next = queue[0];
  if (!next) return;
  const left = restLeft(performance.now(), lastKey, next.asked);
  if (left > 0) { timer = window.setTimeout(turn, left + 10); return; }
  queue.shift();
  next.run();
  if (queue.length) timer = window.setTimeout(turn, GAP_MS);
}

/** Run when the remote next pauses, after whatever was asked for first. Returns how to call it off. */
export function whenRemoteRests(run: () => void): () => void {
  if (!lastKey) { run(); return () => {}; }
  const piece: Piece = { run, asked: performance.now() };
  queue.push(piece);
  if (!timer) timer = window.setTimeout(turn, 0);
  return () => { const i = queue.indexOf(piece); if (i >= 0) queue.splice(i, 1); };
}
