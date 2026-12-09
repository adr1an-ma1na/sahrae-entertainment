// node --experimental-strip-types speed-check.mjs
// Owner, 2026-12-09: music starts at once, Music scrolls smoothly (lyrics scroll on their own),
// trailers play full screen, the quality shown is the picture's real size, server controls go away.
import { readFileSync } from 'node:fs';
import { honestQuality, readFrameOptions } from './src/services/playerChoices.ts';
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const read = (f) => readFileSync(f, 'utf8');
const Q = [{ id: -1, label: 'Auto' }, { id: 0, label: '1080p' }, { id: 1, label: '720p' }, { id: 2, label: '480p' }];

console.log('\nthe quality shown is the picture\'s');
eq('720p chosen, 480p sent: says 480p, and why', honestQuality({ quality: Q, qualityOn: 1, real: 480 }), { label: '480p', note: 'This server lists 720p but is sending 480p. Another server may have the sharper copy.' });
eq('720p chosen and sent (718 decoded): 720p, no note', honestQuality({ quality: Q, qualityOn: 1, real: 718 }), { label: '720p', note: null });
eq('Auto at 1080p: "Auto · 1080p"', honestQuality({ quality: Q, qualityOn: -1, real: 1080 }).label, 'Auto · 1080p');
eq('Auto held at 480p: a plain word about it', /Playing at 480p for now/.test(honestQuality({ quality: Q, qualityOn: -1, real: 480 }).note || ''), true);
eq('nothing known of the picture: the name chosen', honestQuality({ quality: Q, qualityOn: 0 }), { label: '1080p', note: null });
eq('4K decoded as 2160: "4K"', honestQuality({ quality: Q, qualityOn: -1, real: 2160 }).label, 'Auto · 4K');
eq('the frame\'s report carries the real height', readFrameOptions({ quality: [{ id: 0, label: '720p' }, { id: 1, label: '480p' }], qOn: 0, real: 480 }).real, 480);
eq('nonsense heights are dropped', readFrameOptions({ quality: [{ id: 0, label: '720p' }, { id: 1, label: '480p' }], qOn: 0, real: -3 }).real, 0);

console.log('\nthe server\'s frame');
const fo = read('./android-overlay/app/src/main/assets/frame-options.js');
eq('reports the decoded height', /o\.real = mv && mv\.videoHeight > 0/.test(fo), true);
eq('only a person keeps the bar awake (no synthetic or still "moves")', /e\.isTrusted === false/.test(fo) && /Math\.abs\(e\.clientX - px\) < 4/.test(fo), true);

console.log('\nmusic starts at once');
const music = read('./src/hooks/useMusic.tsx');
eq('the playing second is not in the music context (no redraw of Music per tick)', /queue, index, current, isPlaying, duration,/.test(music) && !/const \[position, setPosition\] = useState/.test(music), true);
eq('only what shows the time subscribes', /export function useMusicPosition\(\)/.test(music), true);
eq('the equaliser waits only for audio already here or on its way', /const hs = hifiState\(c\.id\);/.test(music) && /hs !== 'none'/.test(music), true);
eq('a song tapped starts loading with no settle delay', /now \? 0 : 200/.test(music), true);
const view = read('./src/components/MusicView.tsx');
eq('a finger on a song starts it loading (called off when it scrolls)', (view.match(/useTouchPrime\(track\)/g) || []).length, 3);
eq('catalogue songs are matched once they are on screen', (view.match(/ref=\{\(el\) => watchSeen\(el, track\)\}/g) || []).length, 3);

console.log('\nlyrics scroll on their own');
const np = read('./src/components/MusicPlayer.tsx');
eq('no scrollIntoView (it pulled the whole page to each line)', /activeRef\.current\?\.scrollIntoView/.test(np), false);
eq('the lyrics box scrolls itself, and does not hand its scroll to the page', /box\.scrollTo\(/.test(np) && /lyrics-scroll relative h-full overflow-y-auto overscroll-contain/.test(np), true);
eq('scrolling the lyrics stops them following, for a moment', /onWheel=\{hold\} onTouchStart=\{hold\}/.test(np), true);
eq('the panel redraws when the line changes, not every tick', /const LyricsPanel = memo\(/.test(np), true);

console.log('\ntrailers full screen');
const pm = read('./src/components/PlayerModal.tsx');
eq('a trailer gets its own full-screen stage, over everything', /trailer-stage fixed inset-0 z-\[160\]/.test(pm) && /createPortal\(/.test(pm), true);
eq('the browser\'s real full screen, landscape on a phone', /req\?\.call\(el\)/.test(pm) && /entered = true; lockLandscape\(\)/.test(pm), true);
eq('Back / Esc closes the trailer first', /if \(trailerOnRef\.current\) \{ setPlayingTrailer\(null\); return; \}/.test(pm), true);
eq('the small in-card trailer is gone (one picture, one sound)', (pm.match(/youtube-nocookie\.com\/embed\/\$\{playingTrailer\}/g) || []).length, 1);
eq('the quality button says the real size', /honestQuality\(choices\)\.label/.test(pm), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
