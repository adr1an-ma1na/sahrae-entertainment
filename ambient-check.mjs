// The TV's resting screen while music plays and its menu along the top (owner, 2026-12-10).
// node --experimental-strip-types ambient-check.mjs --offline
import { readFileSync } from 'node:fs';
import { ambientDue, isMusicRoute, keepAwake, AMBIENT_IDLE_MS, wakesAmbient, spotAt, SPOTS, softArt, clockOf, shareOf, timeOfDay } from './src/services/ambientCore.ts';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log(`  FAIL ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
};

console.log('when the resting screen comes up');
const base = { tv: true, hasTrack: true, playing: true, covered: false, onMusic: true, idleMs: AMBIENT_IDLE_MS };
eq('music playing, no press for 30 s, on a TV: up', ambientDue(base), true);
eq('a moment sooner: not yet', ambientDue({ ...base, idleMs: AMBIENT_IDLE_MS - 1 }), false);
eq('paused: not', ambientDue({ ...base, playing: false }), false);
eq('nothing loaded: not', ambientDue({ ...base, hasTrack: false }), false);
eq('a film, a match or the music video on screen: not', ambientDue({ ...base, covered: true }), false);
eq('not a TV: not', ambientDue({ ...base, tv: false }), false);
eq('music playing but on another screen: not (owner, 2026-12-14)', ambientDue({ ...base, onMusic: false }), false);
eq('the Music screen is known by its address', ['#/music', '#/music/library', '#/music?x=1', '#/', '#/movies', '#/musicals', ''].map(isMusicRoute), [true, true, true, false, false, false, false]);
eq('the TV stays awake while music plays, and only then', [keepAwake({ tv: true, playing: true }), keepAwake({ tv: true, playing: false }), keepAwake({ tv: false, playing: true })], [true, false, false]);

console.log('\nwhat a press does');
eq('the arrows, OK and Back put it away', ['ArrowUp', 'ArrowRight', 'Enter', 'Escape', 'Backspace'].map(wakesAmbient), [true, true, true, true, true]);
eq('play/pause, skip and volume pass straight to the music', ['MediaPlayPause', 'MediaTrackNext', 'AudioVolumeUp'].map(wakesAmbient), [false, false, false]);

console.log('\nthe picture moves (burn-in)');
eq('starts in the middle', spotAt(0), { x: 0, y: 0 });
eq('goes round and back', spotAt(SPOTS.length), spotAt(0));
eq('every place differs from the last', SPOTS.every((s, i) => i === 0 || JSON.stringify(s) !== JSON.stringify(SPOTS[i - 1])), true);

console.log('\nthe soft cover behind');
eq('Deezer: the 120 px copy', softArt('https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg'), 'https://e-cdns-images.dzcdn.net/images/cover/abc/120x120-000000-80-0-0.jpg');
eq('YouTube: the small picture without black bars', softArt('https://i.ytimg.com/vi/HQoB61gvVOw/hqdefault.jpg'), 'https://i.ytimg.com/vi/HQoB61gvVOw/mqdefault.jpg');
eq('Google: 120 px', softArt('https://lh3.googleusercontent.com/x=w544-h544-l90-rj'), 'https://lh3.googleusercontent.com/x=w120-h120-l90-rj');
eq('anything else as it is', softArt('https://example.org/a.png'), 'https://example.org/a.png');
eq('no cover: none', softArt(undefined), undefined);

console.log('\nwords and numbers');
eq('3:07 and 1:02:09', [clockOf(187), clockOf(3729)], ['3:07', '1:02:09']);
eq('no time: 0:00', clockOf(NaN), '0:00');
eq('share played stays within 0 and 1', [shareOf(50, 200), shareOf(300, 200), shareOf(5, 0)], [0.25, 1, 0]);
eq('the clock', timeOfDay(new Date(2026, 11, 10, 9, 5)), '09:05');

console.log('\nwired in');
const nav = readFileSync('./src/tv/spatialNavigation.ts', 'utf8');
eq('every press asks the resting screen first', /if \(ambient && ambient\(e\)\) \{ e\.preventDefault\(\); e\.stopImmediatePropagation\(\); return; \}/.test(nav), true);
eq("Android's Back asks it too", /if \(!e && ambient && ambient\(\)\) return true;/.test(nav), true);
eq('Back with nothing open goes to the top menu', /if \(!top\) return backToMenu\(\);/.test(nav), true);
eq('the top menu draws its own focus, not the gold box', /if \(el\.closest\('\.tv-top'\)\) return false;/.test(nav), true);
const app = readFileSync('./src/App.tsx', 'utf8');
eq('the TV, laptops and tablets get the top menu; phones keep their tabs', /\(isTelevision\(\) \|\| wide\) && <TvTopNav/.test(app) && !/<Sidebar/.test(app), true);
eq('the resting screen is on the TV only', /isTelevision\(\) && <AmbientMusic \/>/.test(app), true);
const top = readFileSync('./src/components/TvTopNav.tsx', 'utf8');
const ids = [...top.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
const sidebar = readFileSync('./src/components/Sidebar.tsx', 'utf8');
const sideIds = [...sidebar.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
eq('the top menu reaches every place the sidebar does', sideIds.filter((id) => !ids.includes(id) && id !== 'settings'), []);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
