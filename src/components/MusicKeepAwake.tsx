import { useEffect } from 'react';
import { useMusic } from '../hooks/useMusic';
import { keepAwake } from '../services/keepAwake';

/**
 * Keeps the TV awake while music plays: a TV box's own sleep pauses the app, and songs
 * stopped after half a minute (owner, 2026-12-14). Shows nothing. The resting screen that
 * used to come up as well was removed (owner, 2026-12-18).
 */
export default function MusicKeepAwake() {
  const { isPlaying } = useMusic();
  useEffect(() => {
    if (!keepAwake({ tv: true, playing: isPlaying })) return;
    type Lock = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Lock> } };
    if (!nav.wakeLock) return;
    let lock: Lock | null = null, live = true;
    const take = () => {
      if (!live || document.visibilityState !== 'visible' || lock) return;
      nav.wakeLock!.request('screen').then((l) => { if (live) lock = l; else void l.release().catch(() => {}); }).catch(() => { /* asked again on return */ });
    };
    // Android lets it go when Sahrae leaves the screen: taken again on return.
    const onVis = () => { if (document.visibilityState === 'visible') { lock = null; take(); } };
    take();
    document.addEventListener('visibilitychange', onVis);
    return () => { live = false; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => {}); };
  }, [isPlaying]);
  return null;
}
