// node noads-check.mjs
// No adverts over the picture (owner, 2026-12-30: a "not a robot" QR code over Black Clover
// and football). public/frame-options.js takes them out of every server's page as they are
// added. Its own rules are run here on stand-ins for what the servers really planted.
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const eq = (name, a, b) => {
  if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); }
  else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); }
};
const fo = readFileSync('public/frame-options.js', 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync('src/index.css', 'utf8').replace(/\r\n/g, '\n');
const from = fo.indexOf('var AD_WORDS'), to = fo.indexOf('function takeOut(n)');
eq('the rules are there', from > 0 && to > from, true);

const body = { tagName: 'BODY' }, html = { tagName: 'HTML' }, box = { tagName: 'DIV' };
const doc = { body, documentElement: html };
const el = (tagName, o = {}) => ({
  nodeType: 1, tagName, parentNode: o.in || body, textContent: o.text || '', st: { position: o.pos || 'static', zIndex: String(o.z ?? 'auto') },
  getAttribute: (k) => (k === 'src' ? o.src ?? null : null),
  querySelector: (s) => (s === 'video' ? o.video || null : s === 'iframe' ? (o.frames || [])[0] || null : null),
  querySelectorAll: () => o.frames || [],
  getBoundingClientRect: () => ({ width: o.w || 0, height: o.h || 0 }),
});
const isAdvert = new Function('document', 'getComputedStyle', 'innerWidth', 'innerHeight', fo.slice(from, to) + '\nreturn isAdvert;')(doc, (n) => n.st, 1280, 720);

console.log('\ntaken out');
eq('VidFast: the QR code (a frame with no address, pinned, still 0 x 0)', isAdvert(el('IFRAME', { pos: 'fixed', z: 2147483646 })), true);
eq('VidNest: "Click Allow" in a box put after the page', isAdvert(el('DIV', { in: html, pos: 'fixed', z: 2147483647 })), true);
eq('VidSrc.to: the invisible sheet over everything', isAdvert(el('DIV', { pos: 'fixed', z: 2147483647, w: 1280, h: 720 })), true);
eq('VidLink: a full-size link over the film', isAdvert(el('A', { pos: 'fixed', z: 5, w: 1280, h: 720 })), true);
eq('its words give it away at any height', isAdvert(el('DIV', { pos: 'absolute', z: 10, text: "Confirm you're not a robot. Scan the QR-code with your phone" })), true);

console.log('\nleft alone');
eq('the player', isAdvert(el('DIV', { pos: 'fixed', z: 2147483647, video: {} })), false);
eq('a player in a frame of its own', isAdvert(el('IFRAME', { pos: 'absolute', z: 1, src: 'https://player.example/embed/1' })), false);
eq('controls, menus and loaders', [isAdvert(el('DIV', { pos: 'fixed', z: 9999, text: 'Quality 1080p 720p' })), isAdvert(el('DIV', { pos: 'absolute', z: 50 }))], [false, false]);
eq('anything inside the player', isAdvert(el('DIV', { in: box, pos: 'absolute', z: 2147483647 })), false);
eq('a hidden frame a player uses to measure', isAdvert(el('IFRAME', { pos: 'absolute', z: 'auto' })), false);

console.log('\nand');
eq('as they are added, and again as their words arrive', fo.includes('childList: true, subtree: true, attributes: true') && fo.includes('setInterval(sweepAds, 700)'), true);
eq('no player may ask to send notifications', fo.includes("cb('denied')"), true);
eq('never puts a window.Hls of its own: PPV\'s matches died of it (error 104153)', /defineProperty\(window, 'Hls'/.test(fo), false);
eq('players that pack hls.js away are still noted', fo.includes("defineProperty(Object.prototype, 'coreComponents'"), true);

eq('no pop-up, not even from a blank frame made for it', fo.includes('shut(window);') && fo.includes("['contentWindow', 'contentDocument']") && fo.includes("Object.defineProperty(w, 'open', { value: none, writable: false, configurable: false })"), true);

eq('no grey play symbol while a picture loads, YouTube included', fo.indexOf("v.setAttribute('poster', CLEAR)") > 0 && fo.indexOf("v.setAttribute('poster', CLEAR)") < fo.indexOf('window === window.top'), true);

console.log('\nmotion (owner, 2026-12-30: "like Apple\'s")');
eq('windows and sheets really arrive (58 asked by name and nothing answered)', css.includes('.animate-in { animation: arrive .5s var(--spring-smooth) backwards; }'), true);
eq('weak phones and less motion get a plain fade', css.includes('html.low-gfx .animate-in { animation: arrive-fade') && /prefers-reduced-motion: reduce\) \{\n  \.animate-in/.test(css), true);
eq('old web views get a plain curve', css.includes('@supports (animation-timing-function: linear(0, 1))'), true);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
