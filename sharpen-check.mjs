// node --experimental-strip-types sharpen-check.mjs
// Owner, 2026-12-09: "go ahead with the sharpening filter on TV". The real frame helper,
// run against a pretend TV page; and the page-side settings.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SHARP, sharpKernel, stepDown, SHARP_DROP_LIMIT, SHARP_MAX_ROWS, sharpWanted } from './src/services/sharpen.ts';

let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const code = readFileSync('./android-overlay/app/src/main/assets/frame-options.js', 'utf8');

/** A server's page with one film; `drop` frames lost per 2 s tick of 50 shown. */
function page({ width = 1280, height = 720, drop = 0 } = {}) {
  const sent = [], listeners = {}, docListeners = {}, intervals = [], els = {};
  let shown = 0, lost = 0;
  const video = {
    tagName: 'VIDEO', paused: false, ended: false, readyState: 4, currentTime: 30, duration: 2600, videoWidth: width, videoHeight: height,
    style: { filter: '' }, textTracks: [],
    getVideoPlaybackQuality: () => ({ totalVideoFrames: shown, droppedVideoFrames: lost }),
    play() { return Promise.resolve(); }, pause() {},
  };
  const mk = (tag) => {
    const el = { tag, attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; if (k === 'id') els[v] = this; }, appendChild(c) { this.kids.push(c); return c; } };
    return el;
  };
  const parentWin = { postMessage: (m) => sent.push(m) };
  const win = {
    name: '', top: {}, parent: parentWin,
    location: { hostname: 'player.example', href: 'https://player.example/e/1', ancestorOrigins: ['https://localhost'] },
    addEventListener: (t, f) => { listeners[t] = f; },
    HTMLMediaElement: { prototype: { play() { return Promise.resolve(); } } },
    setInterval: (f) => { intervals.push(f); return intervals.length; }, clearInterval: (i) => { if (i) intervals[i - 1] = () => {}; },
    setTimeout: () => 0, clearTimeout: () => {},
    Promise, JSON, Object, String, Math, Infinity, Array, Date, RegExp, URL,
  };
  win.window = win;
  win.document = {
    readyState: 'complete', scripts: [], hidden: false,
    querySelectorAll: (q) => (q === 'video' ? [video] : []),
    getElementById: (id) => els[id] || null,
    createElementNS: (ns, tag) => mk(tag), createElement: (tag) => mk(tag),
    addEventListener: (t, f) => { (docListeners[t] = docListeners[t] || []).push(f); },
    body: mk('body'), documentElement: mk('html'), head: mk('head'),
  };
  vm.runInNewContext(code, win);
  return {
    video, els, sent,
    states: () => sent.filter((m) => m.sahrae === 'sharpen-state'),
    say: (d) => listeners.message({ data: d, source: parentWin }),
    play: (secs) => { for (let i = 0; i < secs / 2; i++) { shown += 50; lost += drop; intervals.forEach((f) => f()); } },
    fire: (t) => (docListeners[t] || []).forEach((f) => f({ target: video })),
  };
}

console.log('\nthe mask');
eq('Off, Sharp, Sharper', SHARP, [0, 0.2, 0.45]);
eq('Sharp: the pixel lifted, its four neighbours taken away, brightness kept', sharpKernel(0.2), '0 -0.2 0 -0.2 1.8 -0.2 0 -0.2 0');
eq('every kernel sums to 1 (no brighter, no darker)', SHARP.map((a) => +sharpKernel(a).split(' ').reduce((s, x) => s + Number(x), 0).toFixed(6)), [1, 1, 1]);
const fo = readFileSync('./android-overlay/app/src/main/assets/frame-options.js', 'utf8');
eq('the frame copy has the same numbers', fo.includes('var SHARP = [0, 0.2, 0.45]') && fo.includes(`lost / total > ${SHARP_DROP_LIMIT}`) && fo.includes(`* 9 / 16)) <= ${SHARP_MAX_ROWS}`), true);

console.log('\non a server\'s film');
{
  const p = page();
  p.say({ sahrae: 'sharpen', level: 1 });
  eq('on: the film gets the filter', p.video.style.filter, 'url(#sahrae-sharp)');
  const m = p.els['sahrae-sharp-m'], f = p.els['sahrae-sharp'];
  eq('a 3x3 convolution, edges repeated, alpha kept, in sRGB (no colour shift)', [m.attrs.order, m.attrs.kernelMatrix, m.attrs.edgeMode, m.attrs.preserveAlpha, f.attrs['color-interpolation-filters']], ['3', sharpKernel(0.2), 'duplicate', 'true', 'sRGB']);
  eq('the filter covers just the film (no oversized buffer)', [f.attrs.x, f.attrs.y, f.attrs.width, f.attrs.height], ['0', '0', '1', '1']);
  eq('says it is on', p.states().slice(-1)[0], { sahrae: 'sharpen-state', level: 1, ok: true, why: '' });
  p.say({ sahrae: 'sharpen', level: 2 });
  eq('Sharper: the same filter, stronger', m.attrs.kernelMatrix, sharpKernel(0.45));
  p.play(30);
  eq('a box keeping up: stays on', p.video.style.filter, 'url(#sahrae-sharp)');
  p.say({ sahrae: 'sharpen', level: 0 });
  eq('Off: the film as it was', p.video.style.filter, '');
}
{
  const p = page({ drop: 6 }); // 12% of frames lost
  p.say({ sahrae: 'sharpen', level: 2 });
  p.play(8);
  eq('a struggling box: still on before ten seconds of playing', p.video.style.filter, 'url(#sahrae-sharp)');
  p.play(4);
  eq('...then off by itself', p.video.style.filter, '');
  eq('...and says why', p.states().slice(-1)[0], { sahrae: 'sharpen-state', level: 0, ok: false, why: 'slow' });
  p.fire('playing');
  eq('...and does not come back on this film', p.video.style.filter, '');
}
{
  const p = page({ drop: 2 }); // 4%: within what a TV box drops anyway
  p.say({ sahrae: 'sharpen', level: 1 });
  p.play(20);
  eq('a few dropped frames: stays on', p.video.style.filter, 'url(#sahrae-sharp)');
}
console.log('\n720p and lower only (owner, 2026-12-09)');
eq('which pictures', [[1280, 720], [1280, 704], [854, 480], [640, 360], [1280, 536], [1920, 1080], [1920, 800], [3840, 2160], [960, 720]].map(([w, h]) => sharpWanted(w, h)),
  [true, true, true, true, true, false, false, false, true]);
for (const [w, h, name] of [[1920, 1080, '1080p'], [1920, 800, 'a wide film at 1080p (1920x800)'], [3840, 2160, '4K']]) {
  const p = page({ width: w, height: h });
  p.say({ sahrae: 'sharpen', level: 1 });
  eq(name + ': left as it is, and says so', [p.video.style.filter, p.states().slice(-1)[0].why], ['', 'hd']);
}
{
  const p = page({ width: 1280, height: 536 });
  p.say({ sahrae: 'sharpen', level: 1 });
  eq('a wide film at 720p (1280x536): sharpened', p.video.style.filter, 'url(#sahrae-sharp)');
}
{
  const p = page({ width: 1920, height: 1080 });
  p.say({ sahrae: 'sharpen', level: 1 });
  Object.assign(p.video, { videoWidth: 1280, videoHeight: 720 }); p.fire('resize');
  eq('the player drops to 720p mid-film: on', p.video.style.filter, 'url(#sahrae-sharp)');
  Object.assign(p.video, { videoWidth: 854, videoHeight: 480 }); p.fire('resize');
  eq('...to 480p: still on', p.video.style.filter, 'url(#sahrae-sharp)');
  Object.assign(p.video, { videoWidth: 1920, videoHeight: 1080 }); p.fire('resize');
  eq('...back up to 1080p: off, and says why', [p.video.style.filter, p.states().slice(-1)[0].why], ['', 'hd']);
}
{
  const p = page();
  p.say({ sahrae: 'sharpen', level: 0 });
  Object.assign(p.video, { videoWidth: 854, videoHeight: 480 }); p.fire('resize');
  eq('set to Off: a quality change does not turn it on', p.video.style.filter, '');
}
{
  const p = page({ height: 0 });
  p.say({ sahrae: 'sharpen', level: 1 });
  eq('size not known yet: waits', p.video.style.filter, '');
  p.video.videoHeight = 720;
  p.fire('playing');
  eq('...and comes on as the film plays', p.video.style.filter, 'url(#sahrae-sharp)');
}

console.log('\nin Sahrae');
eq('a box that could not keep up steps down: Sharper to Sharp to Off', [stepDown(2), stepDown(1), stepDown(0)], [1, 0, 0]);
const pm = readFileSync('./src/components/PlayerModal.tsx', 'utf8');
eq('TV only, Sharp by default there', /readSharp\(isTelevision\(\)\)/.test(pm) && /!usingClean && isTelevision\(\) && canFrameKick\(\)/.test(pm) && /sharpen=\{isTelevision\(\) \? sharp : 0\}/.test(pm), true);
eq('steps down once per film, not over and over', /slowStreamRef\.current === stream\) return;/.test(pm), true);
eq('Sahrae own player follows quality changes too', readFileSync('./src/services/sharpen.ts', 'utf8').includes("v.addEventListener('resize', follow)"), true);
eq('in the TV strip, under Picture', /picture=\{trackReach \? \{ value: sharp, note: sharpNote, onPick: setSharp \}/.test(pm) && /title=\{picture\.note === 'slow'/.test(readFileSync('./src/components/ui/TvServerStrip.tsx', 'utf8')), true);
eq('Sahrae\'s own player too', /sharpenVideo\(v, sharpen,/.test(readFileSync('./src/components/CleanPlayer.tsx', 'utf8')), true);
eq('the state passes up through a server\'s nested frames', fo.includes("d.sahrae === 'sharpen-state' ||"), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
