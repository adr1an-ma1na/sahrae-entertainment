// node --experimental-strip-types phonenav-check.mjs
// The phone's own navigation (services/phoneNavCore.ts) and the three device layouts (owner, 2026-12-08).
import { readFileSync } from 'node:fs';
const { PHONE_TABS, FAMILY, CHIPS, familyOf, chipsFor, tabTarget, UNDER_HERO } = await import('./src/services/phoneNavCore.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const read = (f) => readFileSync(f, 'utf8');

console.log('\nfour tabs, every page in one');
eq('Home · Live · Listen · My Sahrae', PHONE_TABS.map((t) => t.label), ['Home', 'Live', 'Listen', 'My Sahrae']);
const app = read('./src/App.tsx');
const pages = [...app.matchAll(/case '([a-z]+)':/g)].map((m) => m[1]).filter((p) => !['movie', 'tv-mode'].includes(p));
const homeless = [...new Set(pages)].filter((p) => !Object.values(FAMILY).some((f) => f.includes(p)));
eq('every page App draws belongs to a tab', homeless, []);
const all = Object.values(FAMILY).flat();
eq('no page belongs to two tabs', all.length, new Set(all).size);
eq('each chip is a page of its own tab', Object.entries(CHIPS).every(([f, cs]) => cs.every((c) => FAMILY[f].includes(c.id))), true);
eq('an unknown page falls back to Home', familyOf('nowhere'), 'home');

console.log('\nthe switcher under the header');
eq('Home shows its three, none on', [chipsFor('home').chips.length, chipsFor('home').on], [3, null]);
eq('in Series: Series on, a close chip back to Home', [chipsFor('series').on, chipsFor('series').close], ['series', 'home']);
eq('Listen: Podcasts on, no close (Music is its top)', [chipsFor('podcasts').on, chipsFor('podcasts').close], ['podcasts', null]);
eq('My Sahrae itself has none: its tiles are the switcher', chipsFor('me').chips.length, 0);
eq('inside My List: a close chip back to My Sahrae', [chipsFor('mylist').on, chipsFor('mylist').close], ['mylist', 'me']);
eq('Search has none', chipsFor('search').chips.length, 0);

console.log('\na tab remembers where it was left');
eq('Listen goes back to Podcasts', tabTarget('listen', 'home', { listen: 'podcasts' }), 'podcasts');
eq('first time: the top of the family', tabTarget('live', 'home', {}), 'sports');
eq('tapping the tab you are in: back to its top', tabTarget('listen', 'audiobooks', { listen: 'audiobooks' }), 'music');
eq('Home never returns to Search', tabTarget('home', 'music', { home: 'search' }), 'home');
eq('a stale page from another family is ignored', tabTarget('me', 'home', { me: 'music' }), 'me');

console.log('\nwired in');
const bar = read('./src/components/BottomTabBar.tsx');
eq('the bar is the four tabs, with no More sheet', /PHONE_TABS\.map/.test(bar) && !/More/.test(bar.replace(/\/\*[\s\S]*?\*\//g, '')), true);
eq('My Sahrae wears the profile picture', /activeProfile\?\.avatar/.test(bar), true);
const nav = read('./src/components/Navbar.tsx');
eq('Search is in the phone header', /className=\{`inline-flex text-white p-2 rounded-full/.test(nav), true);
eq('the header carries the chips', /<PhoneChips tab=\{activeTab\}/.test(nav), true);
eq('App draws My Sahrae', /case 'me':[\s\S]{0,40}<MeView/.test(app), true);
const hero = read('./src/components/Hero.tsx');
eq('a phone gets the poster card, not the full-screen banner', /if \(phone\) \{/.test(hero) && /aspect-\[2\/3\]/.test(hero), true);
eq('the Home rows follow the card on a phone', /mt-1 md:-mt-16/.test(app), true);
eq('the chips sit over these pages\' own pictures', [...UNDER_HERO].sort(), ['channels', 'home', 'movies', 'series']);
const css = read('./src/index.css');
eq('TV: a slim rail that opens when the remote moves into it', /\.tv-full:focus-within \{[^}]*width:\s*19rem/.test(css) && /\.tv-full \{[^}]*width:\s*5\.75rem/.test(css), true);
const main = read('./android-overlay/app/src/main/java/com/sahrae/entertainment/MainActivity.java');
eq('the phone app follows Android\'s text size; the TV keeps its own', /setTextZoom/.test(main) && /UiModeManager/.test(main), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
