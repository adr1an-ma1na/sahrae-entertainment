import { useEffect, useRef } from 'react';
import GlyphFrieze from './ui/GlyphFrieze';
import { Home, Headphones, Radio, User } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { haptics } from '../services/haptics';
import { PHONE_TABS, familyOf, tabTarget, type PhoneTab } from '../services/phoneNavCore';

/**
 * The phone's tab bar (owner, 2026-12-08: "it should feel as if it is an app meant for the
 * mobile phone"): four tabs, Home · Live · Listen · My Sahrae (phoneNavCore.ts), with
 * each family's pages a chip away under the header (PhoneChips in Navbar). The "More"
 * sheet is gone: nothing is two taps deep. My Sahrae wears the profile's own picture,
 * as a phone app's account tab does. Hidden from tablet width up, where the sidebar is.
 */
const ICONS: Record<PhoneTab, typeof Home> = { home: Home, live: Radio, listen: Headphones, me: User };

export default function BottomTabBar({ activeTab, setActiveTab }: { activeTab: string; setActiveTab: (t: string) => void }) {
  const { activeProfile } = useAuth();
  // Where each family was left, so its tab returns there.
  const last = useRef<Partial<Record<PhoneTab, string>>>({});
  useEffect(() => { last.current[familyOf(activeTab)] = activeTab; }, [activeTab]);
  const on = familyOf(activeTab);
  const lit = PHONE_TABS.findIndex((x) => x.id === on);
  const litX = lit >= 0 ? `${(lit + 0.5) * (100 / PHONE_TABS.length)}%` : undefined;

  return (
    <nav aria-label="Sahrae" className="phone-tabs frieze-host md:hidden fixed bottom-0 left-0 right-0 z-[90] glass border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
      {/* The sidebar's hieroglyphs, as a frieze along the bar (owner, 2026-11-19). */}
      <GlyphFrieze litX={litX} />
      <div className="relative flex items-stretch">
        {lit >= 0 && <span className="tab-pill" aria-hidden style={{ width: `${100 / PHONE_TABS.length}%`, transform: `translateX(${lit * 100}%)` }}><span className="w-16 h-8 rounded-full bg-amber-700" /></span>}
        {PHONE_TABS.map((x) => {
          const Icon = ICONS[x.id];
          const active = on === x.id;
          const avatar = x.id === 'me' ? activeProfile?.avatar : undefined;
          return (
            <button key={x.id} onClick={() => { haptics.tap(); setActiveTab(tabTarget(x.id, activeTab, last.current)); }}
              aria-current={active ? 'page' : undefined} tabIndex={0} data-tv-focusable
              className={`relative flex-1 min-w-0 flex flex-col items-center gap-1 pt-2 pb-1.5 transition-colors ${active ? 'text-zinc-100' : 'text-zinc-400'}`}>
              <span className={`flex items-center justify-center w-16 h-8 rounded-full transition-colors duration-200 ${active ? 'text-amber-100' : ''}`}>
                {avatar
                  ? <img src={avatar} alt="" className={`w-6 h-6 rounded-full object-cover ${active ? 'ring-2 ring-amber-200' : 'opacity-85'}`} />
                  : <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.4 : 2} />}
              </span>
              <span className={`text-[11px] ${active ? 'font-bold' : 'font-medium'}`}>{x.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
