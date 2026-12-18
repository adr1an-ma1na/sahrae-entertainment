/**
 * While music plays on a TV the screen is kept awake (owner, 2026-12-14: on the TV
 * songs stopped after half a minute or so; a TV box's own sleep or screensaver had
 * taken over, which pauses the app).
 */
export const keepAwake = (s: { tv: boolean; playing: boolean }): boolean => s.tv && s.playing;
