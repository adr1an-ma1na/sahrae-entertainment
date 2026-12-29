// node intro-check.mjs
// The opening (SplashIntro.tsx, index.css .hz-*, services/introSound.ts):
// smooth because every animation only moves, scales or fades a layer (owner,
// 2026-11-19: "very laggy … giving off cheap"), four seconds as Netflix's is,
// and its sound landing when the name does.
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const eq = (name, a, b) => {
  if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); }
  else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); }
};

const css = readFileSync('src/index.css', 'utf8').replace(/\r\n/g, '\n');
const tsx = readFileSync('src/components/SplashIntro.tsx', 'utf8');
const snd = readFileSync('src/services/introSound.ts', 'utf8');

console.log('\nonly what the graphics chip does alone');
const frames = [...css.matchAll(/@keyframes (hz-[\w-]+) \{([^@]*?)\}\s*(?=@keyframes|\n\n|\/\*|\.)/g)];
const props = new Set();
for (const [, , body] of frames) for (const m of body.matchAll(/([a-z-]+)\s*:/g)) props.add(m[1]);
eq('keyframes found', frames.length > 20, true);
eq('they change only transform, opacity and visibility', [...props].filter((p) => !['transform', 'opacity', 'visibility'].includes(p)), []);
const block = css.slice(css.indexOf('.hz { --hz'), css.indexOf('.hz-still.hz-out'));
eq('no mask, letter-spacing or background moving', /animation:[^;]*hz-(reveal|track|sheen|iris|grain)\b/.test(block), false);
// The 3D sun (owner, 2026-12-09) is a canvas, but drawn by its worker off this thread (sun-check.mjs).
eq('no film grain, nothing drawn each frame on the page\'s thread', [/hz-grain/.test(tsx), /getContext\(/.test(tsx), tsx.includes('<canvas key={canvasNo} ref={canvasRef} className="hz-canvas" />')], [false, false, true]);
eq('nothing moves before the sound starts', block.includes('.hz:not(.hz-go), .hz:not(.hz-go) * { animation-play-state: paused !important; }') && tsx.includes("classList.add('hz-go')"), true);
eq('the remote\'s ring never shows over the opening', readFileSync('src/index.css', 'utf8').includes('body:has(.hz) .tv-ring { visibility: hidden; }'), true);

console.log('\nNetflix\'s pace, in time with the sound');
const num = (re, s) => Number((re.exec(s) || [])[1]);
const out = num(/const OUT_MS = (\d+)/, tsx), fade = num(/const FADE_MS = (\d+)/, tsx), settled = num(/const SETTLED_MS = (\d+)/, tsx);
eq('four seconds in all', out + fade, 4000);
eq('settled before the dive', settled < out, true);
const hit = num(/export const HIT = ([\d.]+)/, snd);
const land = num(/\.hz-word \{[^}]*animation: hz-land [\d.]+s [^)]*\) ([\d.]+)s/, block);
eq('the name lands on the beat', [hit, land], [1.25, 1.25]);
eq('the dive sounds as the camera dives', /const out = \(\) => \{ setPhase\('out'\); diveSound\(\);/.test(tsx), true);
eq('the push lasts until the dive', num(/hz-push ([\d.]+)s/, block) * 1000, out);

console.log('\nthe sound');
eq('made on the device: no recording fetched', /https?:\/\/|\.mp3|\.wav|\.ogg|fetch\(/.test(snd), false);
eq('can be turned off', snd.includes("export const introSoundOn") && readFileSync('src/components/SettingsView.tsx', 'utf8').includes('Intro sound'), true);
eq('late sound is dropped, not played out of step', snd.includes('if (late > LATEST) { stopIntro(0); return; }') && Number(/LATEST = ([\d.]+)/.exec(snd)[1]) < 1.25, true);
eq('a skip fades it', tsx.includes('stopIntro(0.35)'), true);
eq('nothing is scheduled before the audio clock began (a RangeError silenced it)', /\.(setValueAtTime\([^)]*, |start\()(t0|hit)\)/.test(snd), false);

console.log('\na TV: the same opening, flat');
eq('only weak graphics get the plain scene, not a TV', /const plain = [^;]*low-gfx[^;]*;/.test(tsx) && !/const plain = [^;]*isTelevision/.test(tsx), true);
eq('a TV draws it flat: no 3D planes, no tilt', tsx.includes("const flat = !plain && typeof document !== 'undefined' && isTelevision();") && tsx.includes('const at = (z: number) => (flat ? undefined : plane(z));') && tsx.includes("if (phase === 'done' || reduce || flat) return;"), true);
eq('flat CSS: no perspective, flat planes', block.includes('.hz-flat .hz-scene { perspective: none; }') && block.includes('.hz-flat .hz-plane { transform-style: flat; inset: 0; }'), true);
eq('the sweep of light is drawn on a TV too', tsx.includes('{!plain && <span className="hz-sheenwin">'), true);

console.log('\nthe welcome');
eq('by name, from the profile', tsx.includes('welcomeLine(name, profileId)') && readFileSync('src/App.tsx', 'utf8').includes('name={activeProfile.name} profileId={activeProfile.id}'), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
