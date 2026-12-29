import { useEffect, useRef, useState } from 'react';
import { canFrameKick } from '../services/nativeTap';
import { readFrameOptions, type ChoiceLists, type PlayerChoices } from '../services/playerChoices';
import type { SubFile } from '../services/openSubs';

/**
 * The quality, sound and subtitles a server's own player offers. Android apps only: the
 * website has no way into another site's frame, and there the server's own
 * buttons are in reach of a mouse or a finger anyway.
 *
 * `key` changes when the stream does.
 *
 * `subFiles`: Sahrae's own subtitles for this title (services/openSubs). They go
 * down to the server's player, which offers them when it has none of its own.
 */
export function useFrameChoices(getFrame: () => HTMLIFrameElement | null | undefined, key: string | null, subFiles: SubFile[] | null = null): PlayerChoices | null {
  const [lists, setLists] = useState<ChoiceLists | null>(null);
  const frameRef = useRef(getFrame);
  frameRef.current = getFrame;

  useEffect(() => {
    setLists(null);
    if (!key || !canFrameKick()) return;
    const onMessage = (e: MessageEvent) => {
      const frame = frameRef.current();
      const d = e.data as { sahrae?: unknown; o?: unknown } | null;
      if (!frame || e.source !== frame.contentWindow || !d || typeof d !== 'object' || d.sahrae !== 'frame-options') return;
      const next = readFrameOptions(d.o);
      if (next) setLists(next);
    };
    window.addEventListener('message', onMessage);
    // The player may have reported before this stream's listener was here.
    const ask = window.setTimeout(() => frameRef.current()?.contentWindow?.postMessage({ sahrae: 'options?' }, '*'), 1500);
    return () => { window.removeEventListener('message', onMessage); window.clearTimeout(ask); };
  }, [key]);

  // The frames inside a server's page load at their own pace: say it a few times.
  useEffect(() => {
    if (!key || !subFiles?.length || !canFrameKick()) return;
    const list = subFiles.map((f) => ({ label: f.label, url: f.url, ...(f.alts ? { alts: f.alts } : {}) }));
    const say = () => { try { frameRef.current()?.contentWindow?.postMessage({ sahrae: 'sub-files', list }, '*'); } catch { /* the frame has gone */ } };
    const timers = [0, 1500, 4000, 9000, 16000].map((ms) => window.setTimeout(say, ms));
    // The frame asks for a file's text; only for the files it was given.
    const mine = new Set(subFiles.flatMap((f) => [f.url, ...(f.alts || [])]));
    const onAsk = (e: MessageEvent) => {
      const frame = frameRef.current();
      const d = e.data as { sahrae?: unknown; url?: unknown } | null;
      if (!frame || e.source !== frame.contentWindow || !d || typeof d !== 'object' || d.sahrae !== 'sub-text?' || typeof d.url !== 'string' || !mine.has(d.url)) return;
      const url = d.url;
      fetch(url).then((r) => (r.ok ? r.text() : ''), () => '').then((text) => {
        try { frameRef.current()?.contentWindow?.postMessage({ sahrae: 'sub-text', url, text }, '*'); } catch { /* the frame has gone */ }
      });
    };
    window.addEventListener('message', onAsk);
    return () => { timers.forEach((t) => window.clearTimeout(t)); window.removeEventListener('message', onAsk); };
  }, [key, subFiles]);

  if (!lists) return null;
  const send = (sahrae: string, id: number) => {
    try { frameRef.current()?.contentWindow?.postMessage({ sahrae, id }, '*'); } catch { /* the frame has gone */ }
  };
  return {
    ...lists,
    pickQuality: (id) => { setLists((l) => (l ? { ...l, qualityOn: id } : l)); send('set-quality', id); },
    pickAudio: (id) => { setLists((l) => (l ? { ...l, audioOn: id } : l)); send('set-audio', id); },
    pickSubs: (id) => { setLists((l) => (l ? { ...l, subsOn: id } : l)); send('set-subs', id); },
    shiftSubs: (tenths) => send('sub-shift', tenths),
  };
}
