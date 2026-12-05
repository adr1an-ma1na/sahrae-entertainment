import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock, Download, Flame, Share2, Sparkles, X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { readLog, RECAP_CHANGE } from '../services/recap';
import { monthName, monthRecap, recapMonthFor, shareText, type Recap } from '../services/recapCore';
import { PUBLIC_URL } from '../services/room';
import { openOutside } from '../services/audiobooks';
import { isTelevision } from '../tv/spatialNavigation';

const accent = (name: string, fallback: string) => {
  try { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v ? `rgb(${v.replace(/\s+/g, ' ')})` : fallback; } catch { return fallback; }
};
const loadImg = (src?: string) => new Promise<HTMLImageElement | null>((res) => {
  if (!src) { res(null); return; }
  const i = new Image();
  i.crossOrigin = 'anonymous';
  i.onload = () => res(i);
  i.onerror = () => res(null);
  i.src = src;
  window.setTimeout(() => res(null), 6000);
});

/** The month as a picture, 1080 × 1350 (a phone's share size), for WhatsApp status and chats. */
async function drawRecap(r: Recap): Promise<Blob | null> {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  if (!g) return null;
  const a1 = accent('--acc-rgb', 'rgb(245,158,11)'), a2 = accent('--acc2-rgb', 'rgb(217,70,239)');
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0b0806'); bg.addColorStop(1, '#000');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, rad: number, c: string) => {
    const rg = g.createRadialGradient(x, y, 0, x, y, rad);
    rg.addColorStop(0, c); rg.addColorStop(1, 'transparent');
    g.globalAlpha = 0.55; g.fillStyle = rg; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
  };
  glow(150, 120, 700, a1); glow(1000, 1250, 700, a2);
  const font = (w: number, px: number) => `${w} ${px}px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.fillStyle = '#fff';
  g.font = font(600, 34); g.globalAlpha = 0.75; g.fillText('SAUTI · SAHRAE', 80, 110); g.globalAlpha = 1;
  g.font = font(800, 76); g.fillText(`My ${monthName(r.month)}`, 80, 210);
  g.font = font(900, 150); g.fillText(r.minutes.toLocaleString('en'), 80, 380);
  g.font = font(600, 40); g.globalAlpha = 0.8; g.fillText('minutes of music', 84, 440); g.globalAlpha = 1;

  g.font = font(700, 36); g.globalAlpha = 0.7; g.fillText('TOP ARTISTS', 80, 540); g.globalAlpha = 1;
  r.topArtists.slice(0, 5).forEach((x, i) => {
    g.font = font(800, 48);
    g.fillText(`${i + 1}  ${x.artist}`.slice(0, 32), 80, 610 + i * 66);
  });

  g.font = font(700, 36); g.globalAlpha = 0.7; g.fillText('ON REPEAT', 80, 990); g.globalAlpha = 1;
  const arts = await Promise.all(r.topSongs.slice(0, 3).map((s) => loadImg(s.art)));
  r.topSongs.slice(0, 3).forEach((s, i) => {
    const y = 1020 + i * 96;
    const img = arts[i];
    if (img) { try { g.drawImage(img, 80, y, 80, 80); } catch { /* not drawable */ } }
    else { g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(80, y, 80, 80); g.fillStyle = '#fff'; }
    g.font = font(700, 38); g.fillText(s.title.slice(0, 34), 190, y + 36);
    g.font = font(500, 30); g.globalAlpha = 0.7; g.fillText(s.artist.slice(0, 40), 190, y + 74); g.globalAlpha = 1;
  });
  return new Promise((res) => { try { cv.toBlob((b) => res(b), 'image/png'); } catch { res(null); } });
}

/** Sauti's home: this month (or last, in its first week) as a card that opens the recap. */
export default function MonthRecap() {
  const [log, setLog] = useState(readLog);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setLog(readLog());
    window.addEventListener(RECAP_CHANGE, on);
    return () => window.removeEventListener(RECAP_CHANGE, on);
  }, []);
  const which = recapMonthFor(new Date());
  const r = useMemo(() => monthRecap(log, which.year, which.month), [log, which.year, which.month]);
  // A month of three songs is not a story yet.
  if (!r || r.plays < 5) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} data-tv-focusable
        className="w-full mb-9 p-5 md:p-6 rounded-3xl text-left border border-white/10 relative overflow-hidden group"
        style={{ background: 'linear-gradient(120deg, rgb(var(--acc-rgb) / .35), rgb(var(--acc2-rgb) / .25) 60%, rgba(255,255,255,.03))' }}>
        <p className="lux-kicker">{which.ended ? 'Your month, wrapped' : 'So far this month'}</p>
        <p className="text-2xl md:text-3xl font-display font-extrabold text-white mt-1">Your {monthName(r.month)} in Sauti</p>
        <p className="text-sm text-white/80 mt-1">{r.minutes.toLocaleString('en')} minutes · {r.topArtists[0]?.artist ? `mostly ${r.topArtists[0].artist}` : `${r.songsHeard} songs`}</p>
        <span className="inline-flex items-center gap-1.5 mt-4 h-9 px-4 rounded-full bg-white text-black text-sm font-bold"><Sparkles className="w-4 h-4" /> See it</span>
      </button>
      {open && <RecapSheet r={r} ended={which.ended} onClose={() => setOpen(false)} />}
    </>
  );
}

function RecapSheet({ r, ended, onClose }: { r: Recap; ended: boolean; onClose: () => void }) {
  const [note, setNote] = useState('');
  const native = (() => { try { return Capacitor.isNativePlatform(); } catch { return false; } })();
  const text = shareText(r, PUBLIC_URL);

  const toWhatsApp = () => {
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    if (native) openOutside(url); else window.open(url, '_blank', 'noopener,noreferrer');
  };
  const sharePicture = async () => {
    setNote('');
    const blob = await drawRecap(r);
    if (!blob) { setNote('Could not make the picture on this device.'); return; }
    const file = new File([blob], `sauti-${monthName(r.month).toLowerCase()}.png`, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try { await nav.share({ files: [file], text }); return; } catch { /* closed, or not allowed: save it instead */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setNote('Saved. Attach it in WhatsApp from your pictures.');
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`Your ${monthName(r.month)} in Sauti`} data-tv-layer
      className="fixed inset-0 z-[126] bg-black overflow-y-auto animate-in fade-in duration-300">
      <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(70% 50% at 10% 0%, rgb(var(--acc-rgb) / .45), transparent 70%), radial-gradient(60% 50% at 100% 100%, rgb(var(--acc2-rgb) / .40), transparent 70%)' }} />
      <div className="relative max-w-xl mx-auto px-5 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-16">
        <button onClick={onClose} data-tv-close data-tv-focusable data-tv-autofocus aria-label="Close" className="absolute right-5 top-[calc(env(safe-area-inset-top)+1rem)] w-10 h-10 grid place-items-center rounded-full bg-white/10 text-white"><X className="w-5 h-5" /></button>
        <p className="lux-kicker">{ended ? 'Your month, wrapped' : 'So far this month'}</p>
        <h2 className="text-3xl md:text-4xl font-display font-extrabold text-white mt-1 pr-12">Your {monthName(r.month)} in Sauti</h2>

        <div className="mt-8">
          <p className="text-7xl md:text-8xl font-display font-black text-white tabular leading-none">{r.minutes.toLocaleString('en')}</p>
          <p className="text-lg text-white/75 mt-2">minutes of music, {r.songsHeard} songs by {r.artistsHeard} artists</p>
        </div>

        <section className="mt-10">
          <p className="lux-kicker mb-3">Top artists</p>
          <ol className="space-y-3">
            {r.topArtists.map((a, i) => (
              <li key={a.artist} className="flex items-center gap-4">
                <span className="w-6 text-right text-xl font-black text-white/50 tabular">{i + 1}</span>
                <span className="text-xl font-bold text-white truncate flex-1">{a.artist}</span>
                <span className="text-sm text-white/60 tabular shrink-0">{a.minutes} min</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-10">
          <p className="lux-kicker mb-3">On repeat</p>
          <ul className="space-y-3">
            {r.topSongs.map((s) => (
              <li key={`${s.artist}|${s.title}`} className="flex items-center gap-3">
                {s.art ? <img src={s.art} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" /> : <div className="w-14 h-14 rounded-lg bg-white/10 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white truncate">{s.title}</p>
                  <p className="text-sm text-white/60 truncate">{s.artist}</p>
                </div>
                <span className="text-sm text-white/60 tabular shrink-0">{s.plays} play{s.plays === 1 ? '' : 's'}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10 grid grid-cols-2 gap-3">
          <Fact icon={<CalendarDays className="w-5 h-5" />} big={`${r.daysListened}`} small={`day${r.daysListened === 1 ? '' : 's'} with music`} />
          <Fact icon={<Flame className="w-5 h-5" />} big={`${r.longestStreak}`} small={`day${r.longestStreak === 1 ? '' : 's'} in a row, at best`} />
          <Fact icon={<Sparkles className="w-5 h-5" />} big={`${r.newArtists}`} small={`new artist${r.newArtists === 1 ? '' : 's'} found`} />
          <Fact icon={<Clock className="w-5 h-5" />} big={r.partOfDay} small="when you listen most" />
        </section>

        {isTelevision() ? <p className="mt-10 text-sm text-white/60">To share your month, open Sauti on your phone.</p> : <>
        <div className="mt-10 flex flex-col sm:flex-row gap-3">
          <button onClick={toWhatsApp} data-tv-focusable className="h-12 px-6 rounded-full bg-[#25D366] text-black font-bold flex items-center justify-center gap-2"><Share2 className="w-5 h-5" /> Share to WhatsApp</button>
          {!native && <button onClick={sharePicture} data-tv-focusable className="h-12 px-6 rounded-full bg-white/10 text-white font-bold flex items-center justify-center gap-2"><Download className="w-5 h-5" /> Share the picture</button>}
        </div>
        {native && <p className="text-xs text-white/50 mt-3">To share it as a picture, take a screenshot of this page.</p>}
        {note && <p role="status" className="text-sm text-white/80 mt-3">{note}</p>}
        </>}
        <p className="text-xs text-white/40 mt-8">Counted from the songs played on this device. A play counts after 30 seconds.</p>
      </div>
    </div>
  );
}

function Fact({ icon, big, small }: { icon: React.ReactNode; big: string; small: string }) {
  return (
    <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
      <div className="text-white/60">{icon}</div>
      <p className="text-2xl font-display font-extrabold text-white mt-2 capitalize">{big}</p>
      <p className="text-xs text-white/60">{small}</p>
    </div>
  );
}
