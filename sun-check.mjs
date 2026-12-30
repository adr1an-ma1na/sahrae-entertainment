// node --experimental-strip-types sun-check.mjs
// The opening's 3D sun (owner, 2026-12-09: "Dawn over the dunes" ... "ensure that on
// all devices it is clear ... at least 1080p, 720p ... and this will not cause any lag
// whatsoever"). The sharpness rule, the timeline, the surface texture, the drawing
// program's safety on weak graphics chips, and how the opening uses it.
import { readFileSync } from 'node:fs';
import { DEFAULT_PALETTE, FS, HEAVY, MAX_LINES, MIN_LINES, SUN_REST, SUN_TIMES, VS, emissive, horizonY, makeNoise, renderSize, stepDown, sunPalette, sunState, wasSlow } from './src/services/sunCore.ts';

let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

console.log('\nsharp on every screen: the screen\'s own pixels, 720 to 1080 lines');
const short = ({ w, h }) => Math.min(w, h);
eq('a 1080p TV: 1920 x 1080', renderSize(1920, 1080, 1), { w: 1920, h: 1080 });
eq('a TV whose page is 960 x 540 at 2x: still 1920 x 1080', renderSize(960, 540, 2), { w: 1920, h: 1080 });
eq('a 4K screen: 1080p, not more', renderSize(3840, 2160, 1), { w: 1920, h: 1080 });
eq('a 720p TV: its own 1280 x 720', renderSize(1280, 720, 1), { w: 1280, h: 720 });
eq('a laptop 1440 x 900 at 2x: 1080 lines', short(renderSize(1440, 900, 2)), 1080);
eq('a phone 360 x 800 at 2x: its own 720 x 1600', renderSize(360, 800, 2), { w: 720, h: 1600 });
const tall = renderSize(412, 915, 2.625);
eq('a tall phone at 2.6x: at most 1920 x 1080 worth of pixels, still over 720 lines', [tall.w * tall.h <= 1920 * 1080, short(tall) >= MIN_LINES], [true, true]);
eq('a small old screen: its own pixels (never stretched beyond them)', renderSize(320, 568, 1), { w: 320, h: 568 });
let floorOk = true, capOk = true;
for (const [w, h] of [[640, 360], [800, 480], [1024, 600], [1280, 800], [1366, 768], [1536, 864], [1920, 1200], [2560, 1440], [375, 812], [390, 844], [430, 932], [600, 960]]) {
  for (const dpr of [1, 1.5, 2, 2.75, 3]) {
    const s = renderSize(w, h, dpr), ps = Math.min(Math.round(w * dpr), Math.round(h * dpr));
    if (short(s) < Math.min(ps, MIN_LINES) - 1) floorOk = false;
    if (short(s) > MAX_LINES || short(s) > ps) capOk = false;
  }
}
eq('never under 720 lines on any screen that has them', floorOk, true);
eq('never over 1080 lines, never more than the screen has', capOk, true);

console.log('\nthe scene: dawn over the dunes');
const hz = horizonY(1920, 1080);
eq('the horizon sits where the name\'s layout expects it (55% down)', hz.toFixed(3), '-0.050');
const s0 = sunState(0, -1, hz);
eq('at the start the sun is hidden behind the dunes', s0.y + s0.r < hz, true);
const sName = sunState(SUN_TIMES.name, -1, hz);
eq('when SAHRAE lands (1.25 s, the sound\'s beat) the sun is nearly up', (sName.y - (hz - 0.3)) / (SUN_REST + 0.3) > 0.9, true);
eq('the name lands on the sound\'s beat', [SUN_TIMES.name, Number(/export const HIT = ([\d.]+)/.exec(read('src/services/introSound.ts'))[1])], [1.25, 1.25]);
const sRest = sunState(2.2, -1, hz), sLater = sunState(5, -1, hz);
eq('then it rests above the horizon', sRest.y.toFixed(3), (hz + SUN_REST).toFixed(3));
eq('and stays alive while the app builds: still turning', sLater.spin > sRest.spin, true);
eq('the stars fade as it rises', [s0.stars, sRest.stars], [1, 0.25]);
const dive = sunState(4, 0.75, hz);
eq('the ending: a slow step closer, no dive, no white burst (owner, 2026-12-30)', [dive.r > 0.2 && dive.r < 0.25, dive.white < 0.1, dive.dune], [true, true, 1]);
eq('nothing is white before the dive', sunState(10, -1, hz).white, 0);

console.log('\nthe surface, made once');
const n = makeNoise(256, 7);
eq('256 x 256, four channels', n.length, 256 * 256 * 4);
eq('the same every time (a seed)', makeNoise(256, 7).slice(0, 64).join(), n.slice(0, 64).join());
const at = (x, y, c) => n[(y * 256 + x) * 4 + c];
let seam = 0, step = 0;
for (let c = 0; c < 3; c++) for (let y = 0; y < 256; y++) { seam = Math.max(seam, Math.abs(at(255, y, c) - at(0, y, c)), Math.abs(at(y, 255, c) - at(y, 0, c))); step = Math.max(step, Math.abs(at(128, y, c) - at(127, y, c))); }
eq('it repeats seamlessly: no edge steps bigger than inside it', seam <= step + 4, true);
for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (let i = c; i < n.length; i += 4) { lo = Math.min(lo, n[i]); hi = Math.max(hi, n[i]); } eq(`channel ${'RGB'[c]} uses the full range`, [lo, hi], [0, 255]); }

console.log('\nthe drawing program runs on weak graphics chips');
eq('medium precision where high is missing', FS.includes('#ifdef GL_FRAGMENT_PRECISION_HIGH') && FS.includes('precision mediump float;'), true);
eq('no exp() of something that can grow positive (it overflowed to black)', FS.includes('exp(-dp * 70.0)') && FS.includes('exp(-dp * 7.0)') && !/exp\(-dn/.test(FS), true);
eq('no reversed smoothstep for the sun\'s edge', FS.includes('1.0 - smoothstep(r * 0.993, r, L)') && !FS.includes('smoothstep(r, r'), true);
eq('round the sun the texture wraps by whole turns (no seam)', [/ang \/ TAU \* 3\.0/.test(FS), /ang \/ TAU \* 8\.0/.test(FS), /lon \* 2\.0/.test(FS), /lon \* 16\.0/.test(FS)], [true, true, true, true]);
eq('the less-detailed version drops detail, not pixels', (FS.match(/#ifndef LITE/g) || []).length, 2);
eq('coordinates worked out at full precision in the vertex program', VS.includes('vP = p * uAsp'), true);
eq('a few texture reads per pixel, no loops', !/for\s*\(/.test(FS) && (FS.match(/N\(/g) || []).length <= 9, true);
eq('the heaviest moment covers the whole screen', HEAVY.r > Math.hypot(16 / 9 / 2, 0.5), true);

console.log('\nno lag: drawn off the page\'s thread');
const wk = read('src/services/sunWorker.ts'), ctl = read('src/services/sunIntro.ts'), tsx = read('src/components/SplashIntro.tsx'), css = read('src/index.css');
eq('the canvas is handed to a worker', ctl.includes('transferControlToOffscreen()') && ctl.includes("new Worker(new URL('./sunWorker.ts', import.meta.url)"), true);
eq('only the worker draws', [wk.includes("getContext('webgl'"), /getContext\(/.test(tsx), /getContext\(/.test(ctl)], [true, false, false]);
eq('it keeps its own frame clock', wk.includes('scope.requestAnimationFrame'), true);
eq('each device measured once: full detail, less, 720 lines, a steady 30; none is remembered as unable', ['full > FULL_MS', 'measure(LITE_MS) > LITE_MS', 'ms > HOPELESS_MS', 'ms > LOW_MS'].every((x) => wk.includes(x)) && !wk.includes("tier: 'off'") && !ctl.includes("tier: 'off'"), true);
const steady = (n, late) => [...Array(n - late).fill(16.7), ...Array(late).fill(60)];
eq('a few frames held up while the home page loads are not a slow device (the bug that turned the sun off)', [wasSlow(steady(176, 3)).slow, wasSlow([...steady(150, 5), 371]).slow, wasSlow(steady(176, 20)).slow], [false, false, false]);
eq('a device that is really slow is', [wasSlow(steady(100, 30)).slow, wasSlow(Array(60).fill(34)).slow], [true, true]);
eq('it then gets a lighter sun, never none, however many launches', ['full', 'lite', 'low', 'calm'].map(stepDown), ['lite', 'low', 'calm', 'calm']);
eq('and the page uses that rule', ctl.includes('tier: stepDown(readStored()?.tier)') && wk.includes("if (r.slow) scope.postMessage({ type: 'slow' });"), true);
eq('the lighter sun is still 720 lines', [short(renderSize(1920, 1080, 1, MIN_LINES)), short(renderSize(412, 915, 2.625, MIN_LINES))], [720, 720]);
eq('an answer that came while the page was busy still counts', ctl.includes('window.setTimeout(() => window.setTimeout(giveUp, 60), waitMs)'), true);
eq('the canvas is sized by the sharpness rule, not stretched', ctl.includes('renderSize(w, h, window.devicePixelRatio || 1)') && ctl.includes('canvas.width = size.w; canvas.height = size.h;'), true);
eq('a device that cannot keeps the CSS opening', tsx.includes("setSun(h ? 'on' : 'off')") && tsx.includes("sun !== 'off' ? 'hz-sun3d' : ''"), true);
eq('less motion asked for: a still sun, not the flat one; 2 GB (low-gfx, most TV boxes) does not rule it out', tsx.includes('!playedThisVisit() && sunCandidate()') && tsx.includes('if (reduce) sunRef.current?.still(); else sunRef.current?.go(clockAt);'), true);
eq('ruled out only by no graphics chip, or dying in the opening three times running; a crash elsewhere in the app does not count (owner, 2026-12-29)', ctl.includes('if (gpuReport().software) return false;') && !ctl.includes('safeGraphicsRequested') && ctl.includes('c.n >= SUN_CRASHES'), true);
eq('a start that fails is tried again on a new canvas, within the same wait', tsx.includes('return attempt(n + 1);') && tsx.includes('<canvas key={canvasNo}'), true);
eq('graphics memory taken back while it shows: drawn again on the same clock', ctl.includes("m.type === 'lost'") && tsx.includes('h2.go(clockAt || undefined)'), true);
eq('a TV gets longer to start the worker', tsx.includes('isTelevision() ? SUN_WAIT_TV_MS : SUN_WAIT_MS') && /SUN_WAIT_MS = 3500, SUN_WAIT_TV_MS = 5000/.test(ctl), true);
eq('old measurements start afresh', read('src/services/sunCore.ts').includes("SUN_KEY = 'sahrae.introSun.v4'"), true);
eq('the clock starts after its first frame is drawn, sound with it', tsx.includes("else sunRef.current?.go(clockAt);\n      if (!reduce) playIntro(performance.now());"), true);
eq('the dive starts with the page\'s, and with a skip', tsx.includes("setPhase('out'); diveSound(); if (!reduce) sunRef.current?.out();") && tsx.includes('stopIntro(0.35);\n      sunRef.current?.out();'), true);
eq('the worker is let go once the app shows', tsx.includes("if (phase === 'done') { sunRef.current?.stop();"), true);
eq('the scene turns with the pointer, the tilt or the remote', tsx.includes('sunRef.current?.tilt(tx, ty);'), true);
eq('the flat sky steps aside for it; the name and welcome keep the theme\'s colours', css.includes('.hz-sun3d .hz-dawn') && !css.includes('.hz-sun3d .hz-hello { color:') && css.includes('.hz-sun3d { background: var(--zinc-950); }'), true);

console.log('\nthe scene in the theme set (owner: "the opening should match the theme set")');
const pink = sunPalette({ page: [0.97, 0.95, 0.98], groundTop: [0.85, 0.8, 0.86], acc: [0.93, 0.36, 0.55], acc2: [0.55, 0.7, 0.95], logo1: [0.9, 0.45, 0.6], logo2: [0.7, 0.25, 0.4], logoHi: [1, 0.8, 0.88] }, true);
eq('a light theme: its page colour for the sky, no stars', [pink.sky, pink.light, FS.includes('uStars > 0.01 && uLight < 0.5')], [[0.97, 0.95, 0.98], true, true]);
eq('the sun in the theme\'s own logo shades, at full strength so it still shines', [pink.sunMid.map((v) => +v.toFixed(2)), Math.max(...pink.sunLo)], [[1, 0.5, 0.67], 1]);
eq('the corona and the line in its accents', [pink.glow.map((v) => +v.toFixed(2)), pink.glow2[2]], [[1, 0.39, 0.59], 1]);
eq('a colour that can\'t be read keeps the gold dawn', sunPalette({}, false), DEFAULT_PALETTE);
eq('a dark accent still glows (its hue at full strength)', emissive([0.2, 0.1, 0.05]), [1, 0.5, 0.25]);
eq('no fixed colour left in the scene: sky, sun, corona, dunes and line are the theme\'s', ['uSky', 'uSkyGlow', 'uGround', 'uSunLo', 'uSunMid', 'uSunHi', 'uGlow', 'uGlow2', 'uLine', 'uFlash'].every((u) => FS.includes(u)) && !/vec3\(1\.0, 0\.(52|38|24|3|55|48|68|93), /.test(FS), true);
eq('the light is laid over the sky, never past white (a light sky stays light)', FS.includes('col = 1.0 - (1.0 - bg) * exp(-col * (1.25 - 0.55 * uLight));'), true);
eq('the page reads the theme\'s colours and hands them to the scene', ctl.includes("read('--acc-rgb', true)") && ctl.includes("read('--logo-hi')") && ctl.includes('tier: known, pal }') && wk.includes('if (m.pal) pal = m.pal as SunPalette;') && wk.includes('  colours();'), true);
eq('the canvas is shown at the screen\'s size, never scaled by the dive', css.includes('.hz-sun3d .hz-canvas { position: absolute; inset: 0; width: 100%; height: 100%;') && tsx.indexOf('className="hz-canvas"') < tsx.indexOf('className="hz-scene"'), true);
eq('a launch out of sight (app swapped away, background tab) never marks the device too slow', ctl.includes("document.addEventListener('visibilitychange', onVis);") && ctl.includes('if (!wasHidden) {\n        const miss') && ctl.includes('never none.\n        if (wasHidden) return;'), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
