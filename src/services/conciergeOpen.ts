/** Home's "Don't know what to watch?" opens that page at the Concierge, not at its trailers. */
let wanted = false;
export const askForConcierge = (): void => { wanted = true; };
export const takeConcierge = (): boolean => { const w = wanted; wanted = false; return w; };
