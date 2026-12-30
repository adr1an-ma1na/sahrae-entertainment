import { useState, useEffect, useRef } from 'react';
import { Search, Bell, BellOff, User, Sun, Moon, LogIn, Palette, MonitorSmartphone, X } from 'lucide-react';
import { FOLLOWS_CHANGED, muteAll, notifyPrefs } from '../services/notify';
import { chipsFor } from '../services/phoneNavCore';
import { OPEN_REMOTE } from './RemotePanel';
import { FOCUS_SEARCH } from './SearchBox';
import { isTelevision } from '../tv/spatialNavigation';
import { useTheme } from '../hooks/useTheme';
import { useNotifications } from '../hooks/useNotifications';
import { OPEN_EVENT } from '../services/deviceNotify';
import { getImageUrl } from '../services/tmdb';
import { useAuth } from '../hooks/useAuth';
import AuthModal from './AuthModal';
import ProfileModal from './ProfileModal';
import ThemePicker from './ui/ThemePicker';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onSearch: (query: string) => void;
  onPlay: (id: number, type: 'movie' | 'tv', startInInfo?: boolean) => void;
}

export const OPEN_PROFILE = 'sahrae:open-profile';

export default function Navbar({ activeTab, setActiveTab, onPlay }: NavbarProps) {
  const [isScrolled, setIsScrolled] = useState(false);
  const { theme, pick } = useTheme();
  const [isThemeOpen, setIsThemeOpen] = useState(false);
  const themeRef = useRef<HTMLDivElement>(null);
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearNotifications } = useNotifications();
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const { user, activeProfile } = useAuth();

  useEffect(() => {
    // The bar is not drawn on a TV (index.css), and asking where the page is on every step
    // of a scroll made the browser work it out again each time.
    if (isTelevision()) return;
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 0);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);


  const [muted, setMuted] = useState(() => notifyPrefs().muted);
  useEffect(() => {
    const on = () => setMuted(notifyPrefs().muted);
    window.addEventListener(FOLLOWS_CHANGED, on);
    return () => window.removeEventListener(FOLLOWS_CHANGED, on);
  }, []);

  const tabs = [
    { id: 'home', label: 'Home' },
    { id: 'movies', label: 'Movies' },
    { id: 'series', label: 'Series' },
    { id: 'channels', label: 'What to Watch' },
    { id: 'mylist', label: 'My List' },
    { id: 'continue', label: 'Continue Watching' },
    { id: 'tv', label: 'Live TV' },
    { id: 'sports', label: 'Live Sports' },
    { id: 'music', label: 'Sauti' },
    { id: 'audio', label: 'Radio' },
    { id: 'downloads', label: 'Downloads' },
  ];

  // At the top of a page that opens on a poster the bar has no surface of its own:
  // the wordmark and icons sit on the artwork, whose own shading (Hero) keeps them
  // legible. A shaded strip here ended in a visible line across the picture.
  const overHero = !isScrolled && ['home', 'movies', 'series'].includes(activeTab);

  // Settings (SettingsView.tsx) asks for the account window, which lives here.
  useEffect(() => {
    const open = () => setIsProfileModalOpen(true);
    window.addEventListener(OPEN_PROFILE, open);
    return () => window.removeEventListener(OPEN_PROFILE, open);
  }, []);

  return (
    <>
    <nav className={`md:hidden fixed top-0 left-0 right-0 tv-navbar z-40 transition-all duration-500 pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] ${overHero ? 'dark bg-transparent' : isScrolled ? 'nav-solid bg-zinc-950/95 border-b border-white/10' : 'nav-solid bg-gradient-to-b from-black/60 via-black/25 to-transparent'}`}>
      <div className="px-4 md:px-12 py-2.5 md:py-4 flex items-center justify-between">
        <div className="flex items-center gap-8 md:gap-12 min-w-0 flex-1">
          <h1
            className={`nav-wordmark brand-mark text-2xl md:text-3xl font-black tracking-tighter cursor-pointer whitespace-nowrap shrink-0 lg:hidden`}
            onClick={() => setActiveTab('home')}
          >
            {/* SAHRAE alone: "ENTERTAINMENT" ran under the search and bell icons on tablets and small laptops (2026-11-01). */}
            <span className="text-gold drop-shadow-[0_1px_8px_rgb(var(--acc-rgb)/0.25)]">SAHRAE</span>
          </h1>
          {/* Section nav now lives in the Sidebar (desktop) + BottomTabBar (mobile). */}
        </div>

        {/* On a phone only: with a sidebar these live in Settings. */}
        <div className="flex md:hidden items-center gap-2 sm:gap-4 md:gap-6 shrink-0">
          {/* Opens the Search page, where the one search box is: top right, where a
              phone app keeps it (2026-12-08; it was a bottom tab before). */}
          <button
            type="button"
            onClick={() => { setActiveTab('search'); setTimeout(() => window.dispatchEvent(new Event(FOCUS_SEARCH)), 60); }}
            data-tv-focusable
            className={`inline-flex text-white p-2 rounded-full hover:bg-white/10 transition-colors ${activeTab === 'search' ? 'bg-white/10' : ''}`}
            title="Search" aria-label="Search"
          >
            <Search className="w-5 h-5" />
          </button>
          
          <div className="relative" ref={notificationsRef}>
            <button
              className="text-white p-2 hover:bg-white/10 rounded-full transition-colors relative"
              onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
              aria-label="Notifications"
            >
              {muted ? <BellOff className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
              {unreadCount > 0 && !muted && (
                <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-zinc-950"></span>
              )}
            </button>
            
            {isNotificationsOpen && (
              <div className="animate-in fade-in zoom-in-95 origin-top-right absolute right-0 mt-4 w-80 md:w-96 glass rounded-xl shadow-2xl overflow-hidden z-50">
                <div className="p-4 border-b border-white/10 flex items-center justify-between bg-zinc-950/50">
                  <h3 className="font-bold text-white">Notifications</h3>
                  <div className="flex gap-2">
                    {unreadCount > 0 && (
                      <button onClick={markAllAsRead} className="text-xs text-amber-500 hover:text-amber-400 font-medium">
                        Mark all read
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button onClick={clearNotifications} className="text-xs text-zinc-400 hover:text-white font-medium">
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                
                <button onClick={() => muteAll(!muted)} aria-pressed={muted} className="w-full px-4 py-3 border-b border-white/10 flex items-center gap-3 text-left text-sm text-zinc-200 hover:bg-white/5">
                  {muted ? <BellOff className="w-4 h-4 text-amber-400" /> : <Bell className="w-4 h-4" />}
                  <span className="flex-1">{muted ? 'All notifications are muted' : 'Mute all notifications'}</span>
                  <span className="text-xs font-semibold text-amber-500">{muted ? 'Turn on' : 'Mute'}</span>
                </button>
                <div className="max-h-[60vh] overflow-y-auto scrollbar-hide">
                  {notifications.length === 0 ? (
                    <div className="p-8 text-center text-zinc-500 text-sm">
                      Nothing yet. Matches of the teams and sports you watch, and new episodes of your series, will show here.
                    </div>
                  ) : (
                    notifications.map(notif => (
                      <div 
                        key={notif.id} 
                        className={`p-4 border-b border-white/5 flex gap-4 transition-colors hover:bg-white/5 cursor-pointer ${notif.read ? 'opacity-70' : 'bg-amber-500/5'}`}
                        onClick={() => {
                          markAsRead(notif.id);
                          window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: notif }));
                          setIsNotificationsOpen(false);
                        }}
                      >
                        {notif.posterPath ? (
                          <img loading="lazy" decoding="async" src={getImageUrl(notif.posterPath, 'w500')} alt="" className="w-12 h-16 object-cover rounded bg-zinc-800 shrink-0" />
                        ) : notif.image ? (
                          <img loading="lazy" decoding="async" src={notif.image} alt="" className="w-12 h-16 object-contain rounded bg-zinc-800 shrink-0 p-1" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                        ) : (
                          <div className="w-12 h-16 bg-zinc-800 rounded shrink-0 flex items-center justify-center">
                            <Bell className="w-5 h-5 text-zinc-500" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className={`text-sm font-bold truncate ${notif.read ? 'text-zinc-300' : 'text-white'}`}>{notif.title}</h4>
                          <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{notif.message}</p>
                          <p className="text-[10px] text-zinc-500 mt-2">
                            {new Date(notif.timestamp).toLocaleDateString()}
                          </p>
                        </div>
                        {!notif.read && (
                          <div className="w-2 h-2 bg-amber-500 rounded-full shrink-0 mt-1"></div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
          

          {/* Phone remote: on a TV it shows the pairing code, on a phone the controls. */}
          <button
            onClick={() => window.dispatchEvent(new Event(OPEN_REMOTE))}
            data-tv-focusable
            className="text-white p-2 hover:bg-white/10 rounded-full transition-colors"
            aria-label={isTelevision() ? 'Pair phone' : 'Phone remote'}
            title={isTelevision() ? 'Pair a phone as the remote' : 'Use this phone as a TV remote'}
          >
            <MonitorSmartphone className="w-5 h-5" />
          </button>

          <div className="relative hidden sm:block" ref={themeRef}>
            <button
              onClick={() => setIsThemeOpen((v) => !v)}
              className="inline-flex text-white p-2 hover:bg-white/10 rounded-full transition-colors"
              aria-label="Choose theme"
              aria-expanded={isThemeOpen}
            >
              {theme === 'light' ? <Sun className="w-5 h-5" /> : theme === 'dark' ? <Moon className="w-5 h-5" /> : <Palette className="w-5 h-5" />}
            </button>
            {isThemeOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setIsThemeOpen(false)} aria-hidden />
                <div className="absolute right-0 mt-3 w-[22rem] max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-6rem)] overflow-y-auto z-50 glass rounded-3xl p-4 shadow-2xl lux-enter">
                  <p className="lux-kicker mb-1">Appearance</p>
                  <p className="text-lg font-display font-extrabold text-white mb-3">Choose your room</p>
                  <ThemePicker theme={theme} onPick={(t) => { pick(t); }} />
                </div>
              </>
            )}
          </div>
          
          {user ? (
            <div className="hidden items-center gap-2">
              {activeProfile && (
                <span className="text-sm font-medium text-zinc-300 hidden sm:block">
                  {activeProfile.name}
                </span>
              )}
              <button type="button" data-tv-focusable aria-label="Profile settings"
                className="w-8 h-8 rounded bg-gradient-to-tr from-amber-500 to-rose-500 flex items-center justify-center cursor-pointer overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                onClick={() => setIsProfileModalOpen(true)}
                title="Profile Settings"
              >
                {activeProfile?.avatar ? (
                  <img loading="lazy" decoding="async" src={activeProfile.avatar} alt="User" className="w-full h-full object-cover" />
                ) : user.photoURL ? (
                  <img loading="lazy" decoding="async" src={user.photoURL} alt="User" className="w-full h-full object-cover" />
                ) : (
                  <User className="w-5 h-5 text-white" />
                )}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setIsAuthModalOpen(true)}
              aria-label="Sign In"
              className="btn-gold flex items-center gap-2 px-4 py-1.5 rounded-full font-semibold text-sm"
            >
              <LogIn className="w-4 h-4" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          )}
        </div>
      </div>
      
      {/* The family switcher (phoneNavCore.ts): the pages of the tab you are in, a
          tap apart, as phone apps keep them under the title. */}
      <PhoneChips tab={activeTab} go={setActiveTab} />
    </nav>

    {/* Modals live OUTSIDE <nav>: the nav's backdrop-blur creates a containing
        block that would otherwise trap these fixed overlays in the top strip. */}
    <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
    <ProfileModal isOpen={isProfileModalOpen} onClose={() => setIsProfileModalOpen(false)} />
    </>
  );
}

function PhoneChips({ tab, go }: { tab: string; go: (t: string) => void }) {
  const { chips, on, close } = chipsFor(tab);
  if (!chips.length) return null;
  return (
    <div className="phone-chips md:hidden flex items-center gap-2 px-4 pb-2.5 overflow-x-auto scrollbar-hide">
      {close && (
        <button type="button" onClick={() => go(close)} aria-label={(close === 'me' ? 'My Sahrae' : 'Home')}
          className="shrink-0 w-8 h-8 rounded-full border border-white/25 bg-black/30 backdrop-blur-md text-white flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
      )}
      {chips.map((c) => (on && on !== c.id && close) ? null : (
        <button key={c.id} type="button" onClick={() => go(c.id)} aria-pressed={on === c.id}
          className={`shrink-0 h-8 px-3.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors border ${on === c.id ? 'bg-white text-zinc-950 border-white' : 'bg-black/30 backdrop-blur-md text-white border-white/25'}`}>
          {c.label}
        </button>
      ))}
    </div>
  );
}
