import { Bell, BellOff, BellRing, Check, MonitorSmartphone, RefreshCw, Settings, User, Users, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { OPEN_EVENT, deviceCanNotify, deviceNotifyOn, showOne, showsATest, turnDeviceNotifyOff, turnDeviceNotifyOn } from '../services/deviceNotify';
import { FOLLOWS_CHANGED, follows, muteAll, muteFollow, muteKind, mutedFollows, notifyPrefs, unmuteFollow } from '../services/notify';
import { KINDS } from '../services/notifyCore';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useNotifications } from '../hooks/useNotifications';
import { getImageUrl } from '../services/tmdb';
import { isTelevision } from '../tv/spatialNavigation';
import { OPEN_PROFILE } from './Navbar';
import { OPEN_REMOTE } from './RemotePanel';
import ThemePicker from './ui/ThemePicker';
import { LuxHeader } from './ui/Lux';
import { askForUpdate, versionNow } from '../services/updates';
import { introSoundOn, setIntroSound } from '../services/introSound';
import { SYNC_STATUS, syncNow, syncStatus } from '../services/cloudSync';
import { hasSupabase } from '../supabase';

/**
 * Whether this device's library (playlists, liked songs, lists) reaches the account,
 * and a button to send and fetch it now (owner, 2026-12-10: playlists imported on the
 * laptop missing from the phone on the same account).
 */
function LibrarySync() {
  const [st, setSt] = useState(syncStatus);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = () => setSt(syncStatus());
    window.addEventListener(SYNC_STATUS, on);
    return () => window.removeEventListener(SYNC_STATUS, on);
  }, []);
  const when = st.okAt ? new Date(st.okAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const run = async () => { setBusy(true); try { await syncNow(); } finally { setBusy(false); } };
  return (
    <div className="mt-4 pt-4 border-t border-white/10 flex items-center gap-3 flex-wrap">
      <p className="text-sm flex-1 min-w-[12rem]">
        {st.error
          ? <span className="text-rose-300">Your playlists and lists could not reach your account: {st.error}</span>
          : <span className="text-zinc-400">{when ? `Playlists and lists in step with your account (${when}).` : 'Playlists and lists are kept with your account.'}</span>}
      </p>
      <button onClick={run} disabled={busy} data-tv-focusable className="lux-chip inline-flex items-center gap-2">
        <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Syncing' : 'Sync now'}
      </button>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lux-card p-5 md:p-6" style={{ transform: 'none' }}>
      <h2 className="text-lg font-display font-bold text-white mb-4">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Everything that used to sit in the top right corner, in one place on the
 * sidebar (owner, 2026-11-08): notifications, language, the phone remote, the
 * theme and profiles. A page rather than small menus, so a TV remote moves
 * through it like any other.
 */
export default function SettingsView({ onPlay }: { onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void }) {
  const { user, activeProfile, setActiveProfile } = useAuth();
  const { theme, pick } = useTheme();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearNotifications } = useNotifications();
  const avatar = activeProfile?.avatar || user?.photoURL;
  const tv = isTelevision();
  const button = 'lux-chip inline-flex items-center gap-2';
  const [introSound, setIntroSoundState] = useState(introSoundOn);
  // Notifications on the device itself, and what Sahrae has learned to announce.
  const [deviceOn, setDeviceOn] = useState(deviceNotifyOn);
  const [deviceRefused, setDeviceRefused] = useState(false);
  const [followed, setFollowed] = useState(() => follows());
  const [silenced, setSilenced] = useState(() => mutedFollows());
  const [prefs, setPrefs] = useState(notifyPrefs);
  useEffect(() => {
    const on = () => { setFollowed(follows()); setSilenced(mutedFollows()); setPrefs(notifyPrefs()); setDeviceOn(deviceNotifyOn()); };
    window.addEventListener(FOLLOWS_CHANGED, on);
    return () => window.removeEventListener(FOLLOWS_CHANGED, on);
  }, []);
  const toggleDevice = async () => {
    if (deviceOn) { await turnDeviceNotifyOff(); setDeviceOn(false); return; }
    const ok = await turnDeviceNotifyOn();
    setDeviceOn(ok);
    setDeviceRefused(!ok);
    if (ok) window.dispatchEvent(new Event(FOLLOWS_CHANGED)); // given its first ones now
  };

  return (
    <div className="pt-[calc(env(safe-area-inset-top)+6rem)] md:pt-12 px-4 md:px-12 pb-16 max-w-4xl mx-auto min-h-screen relative">
      <LuxHeader kicker={<><Settings className="w-3.5 h-3.5" /> Sahrae</>} title="Settings" />

      <div className="space-y-5">
        <Section title="Profile">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="w-14 h-14 rounded-full overflow-hidden bg-gradient-to-tr from-amber-500 to-rose-500 flex items-center justify-center shrink-0">
              {avatar ? <img src={avatar} alt="" className="w-full h-full object-cover" /> : <User className="w-7 h-7 text-[#fff]" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold text-white truncate">{activeProfile?.name || user?.displayName || 'Your profile'}</p>
              {user?.email && <p className="text-sm text-zinc-400 truncate">{user.email}</p>}
            </div>
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => window.dispatchEvent(new Event(OPEN_PROFILE))} data-tv-focusable data-tv-initial className={button}><User className="w-4 h-4" /> Account</button>
              <button onClick={() => setActiveProfile(null)} data-tv-focusable className={button}><Users className="w-4 h-4" /> Switch profile</button>
            </div>
          </div>
          {hasSupabase && user && <LibrarySync />}
        </Section>

        <Section title="Phone remote">
          <p className="text-sm text-zinc-400 mb-3">{tv ? 'Pair a phone and use it as the remote for this TV.' : 'Use this phone as the remote for a TV.'}</p>
          <button onClick={() => window.dispatchEvent(new Event(OPEN_REMOTE))} data-tv-focusable className={button}>
            <MonitorSmartphone className="w-4 h-4" /> {tv ? 'Pair a phone' : 'Open the remote'}
          </button>
        </Section>

        <Section title="Theme">
          <ThemePicker theme={theme} onPick={pick} />
        </Section>

        <Section title="Intro sound">
          <p className="text-sm text-zinc-400 mb-3">The sound of the opening when Sahrae starts.</p>
          <div className="flex gap-2" role="group" aria-label="Intro sound">
            <button onClick={() => { setIntroSound(true); setIntroSoundState(true); }} aria-pressed={introSound} data-tv-focusable className="lux-chip">On</button>
            <button onClick={() => { setIntroSound(false); setIntroSoundState(false); }} aria-pressed={!introSound} data-tv-focusable className="lux-chip">Off</button>
          </div>
        </Section>

        <Section title={unreadCount ? `Notifications (${unreadCount} new)` : 'Notifications'}>
          <p className="text-sm text-zinc-400 mb-3">Sahrae tells you about matches of the teams and sports you watch, new episodes of your series, and films on your list.</p>
          <div className="mb-4 flex gap-2" role="group" aria-label="All notifications">
            <button onClick={() => muteAll(false)} aria-pressed={!prefs.muted} data-tv-focusable className={button}><Bell className="w-4 h-4" /> On</button>
            <button onClick={() => muteAll(true)} aria-pressed={prefs.muted} data-tv-focusable className={button}><BellOff className="w-4 h-4" /> Muted</button>
          </div>
          {prefs.muted ? <p className="text-sm text-zinc-300 mb-4">Everything is muted. You will hear nothing from Sahrae until you turn it back on.</p> : (
            <div className="mb-4">
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">Tell me about</p>
              <div className="flex gap-2 flex-wrap">
                {KINDS.map((k) => {
                  const on = !prefs.off.includes(k.id);
                  return <button key={k.id} onClick={() => muteKind(k.id, on)} aria-pressed={on} data-tv-focusable aria-label={`${k.label}: ${on ? 'on, mute' : 'muted, turn on'}`} className={button}>{on ? <Check className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5 opacity-60" />} {k.label}</button>;
                })}
              </div>
            </div>
          )}
          {deviceCanNotify() && !prefs.muted && (
            <div className="mb-4">
              <button onClick={toggleDevice} disabled={prefs.muted} aria-pressed={deviceOn} data-tv-focusable className={button}>
                <BellRing className="w-4 h-4" /> {deviceOn ? 'On this device: on' : 'Notify me on this device'}
              </button>
              {deviceOn && showsATest() && <p className="text-xs text-zinc-400 mt-2"><button onClick={() => void showOne()} className="font-bold text-amber-300 underline underline-offset-2 py-1">Show me one now</button>. If it does not appear, allow notifications for Sahrae in this phone's settings.</p>}
              {deviceRefused && <p className="text-xs text-amber-300 mt-2">Notifications are blocked for Sahrae in this device's settings. Allow them there, then try again.</p>}
            </div>
          )}
          {silenced.length > 0 && !prefs.muted && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">Muted</p>
              <div className="flex gap-2 flex-wrap">
                {silenced.map((f) => (
                  <button key={f.key} onClick={() => unmuteFollow(f.key)} data-tv-focusable aria-label={`Turn notifications back on for ${f.name}`} className={button}><BellOff className="w-3.5 h-3.5 opacity-60" /> {f.name}</button>
                ))}
              </div>
            </div>
          )}
          {followed.length > 0 && !prefs.muted && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">You follow</p>
              <div className="flex gap-2 flex-wrap">
                {followed.map((f) => (
                  <button key={f.key} onClick={() => muteFollow(f.key)} data-tv-focusable title="Stop notifications for this" aria-label={`Stop notifications for ${f.name}`} className={button}>
                    {f.name} <X className="w-3.5 h-3.5 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {notifications.length === 0 ? (
            <p className="text-sm text-zinc-400 flex items-center gap-2"><Bell className="w-4 h-4" /> Nothing new yet.</p>
          ) : (
            <>
              <div className="flex gap-2 mb-3">
                {unreadCount > 0 && <button onClick={markAllAsRead} data-tv-focusable className="lux-chip">Mark all as read</button>}
                <button onClick={clearNotifications} data-tv-focusable className="lux-chip">Clear</button>
              </div>
              <div className="divide-y divide-white/5">
                {notifications.map((n) => (
                  <div key={n.id} role="button" tabIndex={0} data-tv-focusable
                    onClick={() => { markAsRead(n.id); window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: n })); }}
                    className={`flex gap-4 p-3 rounded-lg cursor-pointer hover:bg-white/5 focus:outline-none ${n.read ? 'opacity-70' : ''}`}>
                    {n.posterPath
                      ? <img loading="lazy" decoding="async" src={getImageUrl(n.posterPath, 'w500')} alt="" className="w-12 h-16 object-cover rounded bg-zinc-800 shrink-0" />
                      : n.image ? <img loading="lazy" decoding="async" src={n.image} alt="" className="w-12 h-16 object-contain rounded bg-zinc-800 shrink-0 p-1" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                      : <span className="w-12 h-16 bg-zinc-800 rounded shrink-0 flex items-center justify-center"><Bell className="w-5 h-5 text-zinc-500" /></span>}
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold truncate ${n.read ? 'text-zinc-300' : 'text-white'}`}>{n.title}</p>
                      <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{n.message}</p>
                      <p className="text-[11px] text-zinc-500 mt-1.5">{new Date(n.timestamp).toLocaleDateString()}</p>
                    </div>
                    {!n.read && <span className="w-2 h-2 bg-amber-500 rounded-full shrink-0 mt-1" />}
                  </div>
                ))}
              </div>
            </>
          )}
        </Section>

        <Section title="Updates"><Updates button={button} /></Section>
      </div>
    </div>
  );
}

/** Which version this is, and a way to ask for a newer one (owner's TV, 2026-12-29: none was offered). */
function Updates({ button }: { button: string }) {
  const [version, setVersion] = useState('');
  const [state, setState] = useState<'' | 'looking' | 'shown' | 'none' | 'offline'>('');
  useEffect(() => { void versionNow().then(setVersion); }, []);
  const look = () => { if (state === 'looking') return; setState('looking'); void askForUpdate().then(setState); };
  return (
    <>
      <p className="text-sm text-zinc-400 mb-3">{version ? `This is version ${version}. ` : ''}Sahrae offers updates by itself when you open it.</p>
      <button onClick={look} data-tv-focusable className={button}>{state === 'looking' ? 'Checking…' : 'Check for updates'}</button>
      <p role="status" className="text-sm text-zinc-300 mt-3">{state === 'none' ? 'No newer version was found.' : state === 'offline' ? 'There is no internet connection. Try again when you are back online.' : ''}</p>
    </>
  );
}
