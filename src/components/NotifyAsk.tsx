import { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { deviceCanNotify, notifyAskDue, noteNotifyAsked, showOne, showsATest, turnDeviceNotifyOn } from '../services/deviceNotify';
import { FOLLOWS_CHANGED } from '../services/notify';

/**
 * Asks, once there is something to tell, whether Sahrae may notify outside the app (owner,
 * 2026-12-29: "when outside the app i dont get any notifications"). The switch was only in
 * Settings, off, so hardly anyone had it. Said no, it asks again after two weeks, twice at
 * most; where the system already allows it, nothing is asked (deviceNotify settleDeviceNotify).
 */
export default function NotifyAsk({ ready }: { ready: boolean }) {
  const [open, setOpen] = useState(false);
  const [refused, setRefused] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!ready || open || !deviceCanNotify()) return;
    let live = true;
    const t = window.setTimeout(() => { void notifyAskDue().then((due) => { if (live && due) setOpen(true); }); }, 15_000);
    return () => { live = false; window.clearTimeout(t); };
  }, [ready, open]);
  if (!open || !ready) return null;
  const close = () => { noteNotifyAsked(); setOpen(false); };
  const yes = async () => {
    const ok = await turnDeviceNotifyOn();
    noteNotifyAsked();
    if (!ok) { setRefused(true); return; }
    window.dispatchEvent(new Event(FOLLOWS_CHANGED));
    if (showsATest()) setSent(true); else setOpen(false);
  };
  return (
    <div role="dialog" aria-label="Turn on notifications"
      className="fixed z-[90] left-3 right-3 md:left-auto md:right-6 md:w-[400px] bottom-[calc(env(safe-area-inset-bottom)+9.5rem)] md:bottom-6 lux-spot p-5 animate-in fade-in slide-in-from-bottom-4 duration-300">
      <button onClick={close} aria-label="Not now" className="absolute top-3 right-3 w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"><X className="w-4 h-4" /></button>
      <p className="lux-kicker mb-2"><BellRing className="w-3.5 h-3.5" />Never miss it</p>
      <h2 className="lux-title text-2xl pb-1 pr-8">{sent ? 'You are set' : 'Know the moment it is on'}</h2>
      <p className="text-sm text-zinc-300 mt-1">
        {sent ? "See one arrive now. If it does not, allow notifications for Sahrae in this phone's settings."
          : refused ? "Notifications are blocked for Sahrae in this device's settings. Allow them there, then turn them on in Sahrae's Settings."
          : 'Your teams before they start, new episodes of your series, and films on your list, even when Sahrae is closed. Mute any of it whenever you like.'}
      </p>
      <div className="mt-4 flex gap-2.5">
        {sent ? (
          <>
            <button onClick={() => void showOne()} className="lux-btn px-6 py-2.5 text-sm">Show me one</button>
            <button onClick={() => setOpen(false)} className="btn-glass px-5 py-2.5 text-sm rounded-full font-bold">Done</button>
          </>
        ) : refused ? <button onClick={() => setOpen(false)} className="lux-btn px-6 py-2.5 text-sm">OK</button> : (
          <>
            <button onClick={() => void yes()} className="lux-btn px-6 py-2.5 text-sm">Turn on</button>
            <button onClick={close} className="btn-glass px-5 py-2.5 text-sm rounded-full font-bold">Not now</button>
          </>
        )}
      </div>
    </div>
  );
}
