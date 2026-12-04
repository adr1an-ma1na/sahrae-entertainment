/**
 * Which sections stay built when the viewer goes to another, so coming back is at once.
 *
 * Every change of section threw the old one away and built the new one from nothing: with
 * the processor slowed to a TV's, half a second to 1.4 seconds with the screen frozen, each
 * time, even going back to Home (owner, 2026-12-04: "lag"). The sections people browse are
 * now kept and simply not drawn (index.css, .tab-kept). Live TV, Sports and Flow Channels
 * are not: leaving them must stop what is playing, and it does by closing them.
 */
export const KEEPABLE: readonly string[] = ['home', 'movies', 'series', 'music', 'podcasts', 'audiobooks'];

/**
 * The sections to hold after moving to `active`, the one left last first. Home is never the
 * one let go: it is the largest and the one returned to most. `max` counts the one on screen.
 */
export function keepAfter(kept: readonly string[], active: string, max: number): string[] {
  const order = [active, ...kept.filter((t) => t !== active)].filter((t) => t === active || KEEPABLE.includes(t));
  while (order.length > Math.max(1, max)) {
    let i = order.length - 1;
    if (order[i] === 'home' && i > 1) i -= 1;
    order.splice(i, 1);
  }
  return order;
}

/** How many to hold: a phone with little memory keeps two, so nothing else is pushed out. */
export const keepLimit = (memoryGb: number, tv: boolean): number => (tv ? 5 : memoryGb > 0 && memoryGb <= 4 ? 2 : 4);
