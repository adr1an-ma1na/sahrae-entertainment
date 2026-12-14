// Netflix-style hover previews on posters, the TV server strip putting itself
// away, and the 3D sun on TVs (owner, 2026-12-10).
// node --experimental-strip-types hover-check.mjs --offline
import { readFileSync } from 'node:fs';
import {
  OPEN_MS, TRAILER_MS, LEAVE_GRACE_MS, INFO_H, previewAllowed, trailerAllowed, pickTrailer, trailerSrc, cardWidth, placeCard, isPlayingMessage,
} from './src/services/hoverPreviewCore.ts';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(got)} != ${JSON.stringify(want)}`}`);
};
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

console.log('timing, as on Netflix and as asked');
eq('the poster grows into the card after a short rest', OPEN_MS >= 400 && OPEN_MS <= 900, true);
eq('the trailer starts two seconds after the mouse came to rest (owner)', TRAILER_MS, 2000);
eq('moving between poster and card is not leaving', LEAVE_GRACE_MS > 0 && LEAVE_GRACE_MS < 300, true);

console.log('where it is offered');
eq('a mouse that hovers: yes', previewAllowed({ tv: false, hover: true }), true);
eq('a TV: no (it has its own preview)', previewAllowed({ tv: true, hover: true }), false);
eq('a touch screen: no', previewAllowed({ tv: false, hover: false }), false);
eq('trailer plays normally', trailerAllowed({ dataSaver: false, reduceMotion: false, lowGfx: false }), true);
eq('no trailer on Data Saver', trailerAllowed({ dataSaver: true, reduceMotion: false, lowGfx: false }), false);
eq('no trailer when less motion is asked for', trailerAllowed({ dataSaver: false, reduceMotion: true, lowGfx: false }), false);
eq('no trailer on weak graphics', trailerAllowed({ dataSaver: false, reduceMotion: false, lowGfx: true }), false);

console.log('which trailer');
const vids = [
  { key: 'clip1', site: 'YouTube', type: 'Clip', iso_639_1: 'en' },
  { key: 'teaser', site: 'YouTube', type: 'Teaser', iso_639_1: 'en' },
  { key: 'frTrailer', site: 'YouTube', type: 'Trailer', iso_639_1: 'fr' },
  { key: 'vimeo', site: 'Vimeo', type: 'Trailer', iso_639_1: 'en' },
  { key: 'enTrailer', site: 'YouTube', type: 'Trailer', iso_639_1: 'en' },
];
eq('an English YouTube trailer first', pickTrailer(vids), 'enTrailer');
eq('then any trailer', pickTrailer(vids.filter((v) => v.key !== 'enTrailer')), 'frTrailer');
eq('then a teaser', pickTrailer(vids.filter((v) => v.type !== 'Trailer' || v.site !== 'YouTube')), 'teaser');
eq('a clip alone is not a trailer: the picture stays', pickTrailer([vids[0]]), null);
eq('nothing listed', pickTrailer(undefined), null);
const src = trailerSrc('abc_123');
eq('with sound (owner: "always on, not on mute"), no controls, looping the same video', ['autoplay=1', 'mute=0', 'controls=0', 'loop=1', 'playlist=abc_123', 'enablejsapi=1', 'cc_load_policy=0', 'rel=0'].every((p) => src.includes(p)), true);
eq('muted only when asked', trailerSrc('k', false).includes('mute=1'), true);
eq('from YouTube without its tracking cookies', src.startsWith('https://www.youtube-nocookie.com/embed/abc_123?'), true);

console.log('where the card sits');
eq('bigger: about three times the poster (owner: "can we make it bigger")', cardWidth(160, 1440), 512);
eq('never smaller than 420 or wider than 600', [cardWidth(100, 1440), cardWidth(400, 1440)], [420, 600]);
eq('never wider than the window', cardWidth(160, 320), 288);
const mid = placeCard({ left: 600, top: 400, width: 160, height: 240 }, 1440, 900);
eq('centred on the poster', mid.left + mid.width / 2, 680);
eq('grows from the poster\'s centre', [mid.originX, mid.originY], [680 - mid.left, 520 - mid.top]);
eq('height = 16:9 picture + the info', mid.height, Math.round((512 * 9) / 16) + INFO_H);
const leftEdge = placeCard({ left: 0, top: 400, width: 160, height: 240 }, 1440, 900);
eq('at the start of a row it grows inward', leftEdge.left, 16);
const rightEdge = placeCard({ left: 1380, top: 400, width: 160, height: 240 }, 1440, 900);
eq('at the end of a row it grows inward', rightEdge.left + rightEdge.width, 1440 - 16);
const low = placeCard({ left: 600, top: 820, width: 160, height: 240 }, 1440, 900);
eq('near the bottom it stays on screen', low.top + low.height <= 900 - 8, true);
const besideMenu = placeCard({ left: 100, top: 400, width: 160, height: 240 }, 1440, 900, { left: 260, right: 1440 });
eq('never over the sidebar: kept inside the page area', besideMenu.left, 276);
eq('the app passes the page area', read('src/components/HoverPreview.tsx').includes("t.el.closest('main')"), true);

console.log('the trailer shows only once it plays');
eq('YouTube infoDelivery playing', isPlayingMessage(JSON.stringify({ event: 'infoDelivery', info: { playerState: 1 } })), true);
eq('onStateChange playing', isPlayingMessage({ event: 'onStateChange', info: 1 }), true);
eq('buffering is not playing', isPlayingMessage(JSON.stringify({ event: 'infoDelivery', info: { playerState: 3 } })), false);
eq('other messages', [isPlayingMessage('nonsense'), isPlayingMessage(null), isPlayingMessage({ sahrae: 'x' })], [false, false, false]);

console.log('wired into the app');
const card = read('src/components/PosterCard.tsx'), hp = read('src/components/HoverPreview.tsx'), app = read('src/App.tsx');
eq('mouse only, never on a TV', hp.includes("if (TV_HERE) return {};") && (hp.match(/if \(e\.pointerType === 'mouse'\)/g) || []).length === 2, true);
eq('every title card gets it: posters, the Top 10, an actor\'s films (owner: not working on the Top 10)', [card, read('src/components/Top10Row.tsx'), read('src/components/TalentExplorer.tsx')].every((s) => s.includes('{...hoverHandlers(item, ')), true);
eq('one card for the app, not on a TV', app.includes('{isTelevision() ? <TvFocusPreview /> : <HoverPreview />}'), true);
const tf = read('src/components/ui/TrailerFrame.tsx'), tvp = read('src/components/TvFocusPreview.tsx'), css = read('src/index.css');
eq('the video fades in only once playing', hp.includes("${playing ? 'opacity-100' : 'opacity-0'}") && hp.includes('onPlaying={() => setPlaying(true)}') && tf.includes('!isPlayingMessage(e.data)) return;'), true);
eq('only messages from its own trailer count', tf.includes('if (e.source !== frame.current?.contentWindow'), true);
eq('sound on by default; muting holds for the visit', hp.includes('let soundOn = true;'), true);
eq('if the browser refuses sound before a click, it starts muted rather than not at all', tf.includes("if (soundRef.current) { send('mute'); onMutedFallback?.(); }") && hp.includes('onMutedFallback={() => setSound(false)}'), true);
eq('once ready it is told to play, and told again until it does (owner, 2026-12-14)', [tf.includes('"onReady"'), /for \(const ms of \[250, 1200, 2400\]\) later\(ms, \(\) => send\('playVideo'\)\)/.test(tf)], [true, true]);
eq('the sound button never reloads the video', tf.includes('const [src] = useState(() => trailerSrc(videoKey, sound));'), true);
eq('Play, My List and More info, as on Netflix', ['openPlayer({ mediaId: item.id, mediaType: type, startInInfo: !!comingOn(item) })', 'toggleMyList(', "aria-label=\"More info\""].every((s) => hp.includes(s)), true);
eq('scrolling, a key, leaving the window or opening a title closes it', ["addEventListener('scroll', close", "addEventListener('keydown', close, true)", "addEventListener('blur', close)", 'if (playerOpen) closeHoverPreview();'].every((s) => hp.includes(s)), true);
eq('sound from the trailer quiets the music', tf.includes("new CustomEvent('sahrae:audioclaim', { detail: 'video' })"), true);

console.log('TV: the trailer plays in the large preview');
eq('two seconds after the remote stops, with sound', tvp.includes('TRAILER_MS - (performance.now() - focusAt.current)') && tvp.includes('videoKey={trailer} sound '), true);
eq('moving on stops it at once', tvp.includes('if (want.current !== p) { setTrailer(null); setPlaying(false);'), true);
eq('opening a title, leaving the rows or the app going away stops it', tvp.includes('if (!shown || !visible || playerOpen) return;') && tvp.includes('{trailer && !playerOpen && (') && tvp.includes("if (document.visibilityState !== 'visible') { setTrailer(null);"), true);
eq('not on Data Saver or with less motion; a 2 GB TV still gets it', tvp.includes('dataSaver: isDataSaver()') && tvp.includes('lowGfx: false'), true);
eq('cropped to fill the picture, shown once playing', css.includes('.tv-preview-video iframe {') && tvp.includes('style={{ opacity: playing ? 1 : 0 }}'), true);

console.log('TV server strip');
const strip = read('src/components/ui/TvServerStrip.tsx');
eq('goes by itself after 3 s, not 7', /export const STRIP_IDLE_MS = 3000;/.test(strip) && !strip.includes('7000'), true);
eq('any pick puts it away at once', strip.includes('onClick={() => { onPick(c.id); onDone?.(); }}') && (strip.match(/onDone=\{onDone\}/g) || []).length === 6, true);
eq('the film and Sports both pass it', read('src/components/PlayerModal.tsx').includes('onDone={strip.close}') && read('src/components/SportsView.tsx').includes('onDone={strip.close}'), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
