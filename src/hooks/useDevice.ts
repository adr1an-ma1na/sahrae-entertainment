import { useEffect, useState } from 'react';
import { isTelevision } from '../tv/spatialNavigation';

/**
 * Which kind of screen this is, for layouts that are arranged differently on each
 * (owner, 2026-12-08: "the features are the same, but arranged in a different manner",
 * as Netflix arranges its phone, TV and laptop apps):
 *
 *   tv      a television with a remote (the TV app, or a TV browser)
 *   phone   a phone-sized touchscreen (under 768 CSS px across)
 *   laptop  everything else: laptops, desktops, tablets
 *
 * Also written on <html> as device-tv / device-phone / device-laptop for CSS.
 */
export type Device = 'tv' | 'phone' | 'laptop';

const PHONE = '(max-width: 767px)';
export function deviceNow(): Device {
  if (isTelevision()) return 'tv';
  try { return window.matchMedia(PHONE).matches ? 'phone' : 'laptop'; } catch { return 'laptop'; }
}

function mark(d: Device) {
  const c = document.documentElement.classList;
  c.toggle('device-tv', d === 'tv');
  c.toggle('device-phone', d === 'phone');
  c.toggle('device-laptop', d === 'laptop');
}

export function useDevice(): Device {
  const [d, setD] = useState<Device>(deviceNow);
  useEffect(() => {
    mark(d);
    let mq: MediaQueryList | null = null;
    try { mq = window.matchMedia(PHONE); } catch { /* no matchMedia */ }
    const on = () => { const n = deviceNow(); setD(n); mark(n); };
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, [d]);
  return d;
}
