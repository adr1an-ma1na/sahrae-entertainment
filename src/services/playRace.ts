/**
 * The song someone pressed Play on must not wait for a slow server (owner,
 * 2026-12-18: "fix the music taking long to start"). Measured with the matching
 * servers not answering: 22.6 s of silence for one song, then the song was
 * dropped and the next one began the same wait.
 *
 * `raceLanes` asks one source, and the next one as soon as the first fails or
 * has had its head start, and takes the first good answer. It always settles by
 * `capMs`, whatever the sources do. Pure, so it is tested alone (playrace-check.mjs).
 */

/** One source: its answer, or null for "could not answer". */
export type Lane<T> = () => Promise<T | null>;

export interface RaceResult<R> {
  /** The first answer that `pick` accepted. */
  hit: R | null;
  /** Some source did answer: without a hit, the thing is not there. False: nobody could say. */
  answered: boolean;
}

export function raceLanes<T, R>(
  lanes: Lane<T>[],
  pick: (answer: T) => R | null,
  { headStartMs, capMs }: { headStartMs: number; capMs: number },
): Promise<RaceResult<R>> {
  return new Promise((resolve) => {
    let next = 0, open = 0, answered = false, done = false;
    let head: ReturnType<typeof setTimeout> | undefined;
    const finish = (hit: R | null) => {
      if (done) return;
      done = true;
      clearTimeout(head); clearTimeout(cap);
      resolve({ hit, answered });
    };
    const cap = setTimeout(() => finish(null), capMs);
    const start = () => {
      clearTimeout(head);
      if (done) return;
      if (next >= lanes.length) { if (!open) finish(null); return; }
      const lane = lanes[next++];
      open++;
      if (next < lanes.length) head = setTimeout(start, headStartMs);
      Promise.resolve().then(lane).catch(() => null).then((answer) => {
        open--;
        if (done) return;
        if (answer !== null) {
          answered = true;
          const hit = pick(answer);
          if (hit !== null) { finish(hit); return; }
        }
        start(); // no use: the next source now, without waiting out the head start
      });
    };
    start();
  });
}

/** `p`, or null once `ms` have passed (a database call has no time limit of its own). */
export function within<T>(p: PromiseLike<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

/**
 * Does YouTube say it will not play `id` here? Either as an error (100: gone; 101 and 150:
 * not outside YouTube), or, when the song was given to a player already loaded, only as
 * "auth" in the video's details.
 */
export function saysRefused(d: { event?: string; info?: unknown } | null, id: string): boolean {
  if (!d) return false;
  if (d.event === 'onError') return [100, 101, 150].includes(Number(d.info));
  const v = (d.info as { videoData?: { video_id?: string; errorCode?: string | null } } | null)?.videoData;
  return !!v && v.video_id === id && v.errorCode === 'auth';
}

/**
 * YouTube cut the stream of `id` off part-way (owner, 2026-12-29: "stops midway ... usually
 * close to a minute"; seen on the emulator as "ump.spsrejectfailure" at 41 to 59 s, no error
 * event sent). The song itself is fine: loaded afresh it carries on.
 */
export function saysCut(d: { info?: unknown } | null, id: string): boolean {
  const v = (d?.info as { videoData?: { video_id?: string; errorCode?: string | null } } | null | undefined)?.videoData;
  return !!v && v.video_id === id && typeof v.errorCode === 'string' && v.errorCode.startsWith('ump.');
}
/** The `n`th cut (from 0) with no good stretch of playing in between: afresh, then another upload of it. */
export const cutStep = (n: number): 'reload' | 'other' | 'leave' => (n < 2 ? 'reload' : n === 2 ? 'other' : 'leave');

/**
 * A song told to play that has not started, with Sahrae on screen: what to do now.
 * `state` is YouTube's (-1 unstarted, 5 cued; 3 is downloading, which is left alone).
 */
export function stuckStep(s: { state: number; stuckMs: number; nudged: boolean; reloads: number }): 'wait' | 'nudge' | 'reload' | 'giveup' {
  if (s.state !== -1 && s.state !== 5) return 'wait';
  if (s.stuckMs >= 8000) return s.reloads < 2 ? 'reload' : 'giveup';
  return s.stuckMs >= 3500 && !s.nudged ? 'nudge' : 'wait';
}

/**
 * A song that was playing and has stopped moving (owner, 2026-12-29: "stops midway ...
 * usually close to a minute"). YouTube's player can sit in "buffering" for good when its
 * stream is cut off, and that state used to be left alone. `stalledMs` is how long the
 * song's clock has stood still; `tries` what was done already for this stall.
 * seek: ask for the same moment again. reload: the song afresh, at that moment. other:
 * another upload of it, at that moment. Offline, nothing is tried: it plays on by itself.
 */
export function stallStep(s: { stalledMs: number; tries: number; online: boolean }): 'wait' | 'seek' | 'reload' | 'other' | 'giveup' {
  if (!s.online) return 'wait';
  const at = [3500, 9000, 18000, 32000][s.tries];
  if (at === undefined || s.stalledMs < at) return 'wait';
  return (['seek', 'reload', 'other', 'giveup'] as const)[s.tries];
}
