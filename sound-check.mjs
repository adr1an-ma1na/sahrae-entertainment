// node --experimental-strip-types sound-check.mjs
// Sauti's sound: the curve's maths, the boosts, stereo width, the signatures, and the
// phone's mirror of them (services/eqCore.ts, eqWeb.ts, eq.ts, AudioFx.java; 2026-12-06).
import { readFileSync } from 'node:fs';
globalThis.localStorage = { _: {}, getItem(k) { return this._[k] ?? null; }, setItem(k, v) { this._[k] = String(v); }, removeItem(k) { delete this._[k]; } };
globalThis.window = globalThis;
globalThis.fetch = async () => ({ ok: false });
const core = await import('./src/services/eqCore.ts');
const { responseAt, curvePeakDb, autoTrim, boostGain, boostPercent, widthMatrix, trebleAtMb, SIGNATURES, BOOST_MAX_MB } = core;
const { EQ_PRESETS, PRESET_EXTRAS, withPreset, loadEq, toggleQuick, quickOn, QUICK_BASS, QUICK_TREBLE } = await import('./src/services/eq.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const flat = { bands: [0, 0, 0, 0, 0], bass: 0, treble: 0 };

console.log('\nthe curve, as the filters make it');
eq('flat is flat everywhere', [50, 1000, 12000].map((hz) => responseAt(flat, hz).toFixed(3)), ['0.000', '0.000', '0.000']);
eq('a +6 dB bell is +6 dB at its centre', near(responseAt({ ...flat, bands: [0, 0, 600, 0, 0] }, 910), 6, 0.01), true);
eq('and leaves the far ends alone', near(responseAt({ ...flat, bands: [0, 0, 600, 0, 0] }, 40), 0, 0.3) && near(responseAt({ ...flat, bands: [0, 0, 600, 0, 0] }, 16000), 0, 0.3), true);
eq('Bass Boost full: +9 dB in the low bass, nothing in the treble', [near(responseAt({ ...flat, bass: 1000 }, 35), 9, 0.4), near(responseAt({ ...flat, bass: 1000 }, 8000), 0, 0.1)], [true, true]);
eq('Treble Boost full: +8 dB in the air, nothing in the bass', [near(responseAt({ ...flat, treble: 1000 }, 16000), 8, 0.5), near(responseAt({ ...flat, treble: 1000 }, 100), 0, 0.1)], [true, true]);
eq('half the slider is half the decibels', near(responseAt({ ...flat, treble: 500 }, 16000), 4, 0.3), true);
const both = { ...flat, bands: [600, 600, 0, 0, 0] };
eq('two neighbouring bells add up: the peak stands above either slider', curvePeakDb(both) > 6.5, true);
eq('cuts cost no headroom: no trim', autoTrim({ ...flat, bands: [-600, -300, 0, -200, -400] }), 1);
eq('the trim takes the curve\'s own peak off', near(20 * Math.log10(autoTrim(both)), -curvePeakDb(both), 1e-9), true);

console.log('\nvolume boost');
eq('0 is 100%, the most is 200%', [boostPercent(0), boostPercent(BOOST_MAX_MB)], [100, 200]);
eq('+3 dB is about 141%', boostPercent(300), 141);
eq('held to its range', [boostGain(-50), boostGain(5000).toFixed(3)], [1, '1.995']);

console.log('\nstereo width');
for (const sp of [0, 400, 1000]) {
  const [same, cross] = widthMatrix(sp);
  eq(`Spatial ${sp / 10}%: the centre (voice, kick) passes at exactly unity`, near(same + cross, 1, 1e-12), true);
}
const [s1, c1] = widthMatrix(1000);
eq('Spatial 100%: the sides 60% wider', near(s1 - c1, 1.6, 1e-12), true);
eq('Spatial 0%: the channels untouched', widthMatrix(0), [1, -0]);
const web = readFileSync('./src/services/eqWeb.ts', 'utf8');
const into = [...web.matchAll(/(\w+(?:\[\d\])?)\.connect\(merger/g)].map((m) => m[1]);
eq('only one-channel lines feed the merger (stereo into it played the EQ in mono)', into.every((n) => /^(same|cross)\[\d\]$/.test(n)) && into.length === 4, true);

console.log('\nthe signatures');
eq('six, each named once', [SIGNATURES.length, new Set(SIGNATURES.map((s) => s.name)).size], [6, 6]);
for (const s of SIGNATURES) {
  const shape = { bands: s.bands, bass: s.bass, treble: s.treble };
  const moves = s.bands.every((b) => Math.abs(b) <= 600);
  const peak = curvePeakDb(shape);
  eq(`${s.name}: hi-fi moves (no band past 6 dB, curve peak ${peak.toFixed(1)} dB under 10)`, moves && peak < 10, true);
  // 2-5 kHz is where a decibel too many tires the ear on long listening.
  eq(`${s.name}: the presence region held within 3 dB`, [2000, 3000, 4000].every((hz) => responseAt(shape, hz) <= 3), true);
  eq(`${s.name}: a preset with its whole voicing`, [!!EQ_PRESETS[s.name], PRESET_EXTRAS[s.name]?.treble === s.treble], [true, true]);
}
eq('Late Night lifts both ends against the middle (equal loudness)', (() => { const l = SIGNATURES.find((s) => s.name === 'Late Night'); const sh = { bands: l.bands, bass: l.bass, treble: l.treble }; return responseAt(sh, 60) > responseAt(sh, 1000) + 3 && responseAt(sh, 12000) > responseAt(sh, 1000) + 2; })(), true);
eq('Warm Vinyl rounds the top', (() => { const v = SIGNATURES.find((s) => s.name === 'Warm Vinyl'); return responseAt({ bands: v.bands, bass: v.bass, treble: v.treble }, 12000) < 0; })(), true);

console.log('\npresets keep the listener\'s level');
const mine = { ...loadEq(), boost: 450, treble: 300 };
const ref = withPreset(mine, 'Reference');
eq('a signature brings its own treble, the volume boost stays', [ref.treble, ref.boost, ref.on, ref.preset], [250, 450, true, 'Reference']);
eq('a genre preset without a treble of its own keeps the listener\'s', withPreset(mine, 'Jazz').treble, 300);
localStorage.setItem('sahrae.eq.v1', JSON.stringify({ on: true, bands: [100, 0, 0, 0, 0], bass: 200, spatial: 0, loud: 0, preset: 'Custom' }));
eq('settings saved before the boosts existed load with them at zero', [loadEq().treble, loadEq().boost, loadEq().bass], [0, 0, 200]);

console.log('\nquick Bass + and Treble +');
const off = { on: false, bands: [300, 0, 0, 200, 400], bass: 0, treble: 0, spatial: 0, loud: 0, boost: 0, preset: 'Rock' };
const b1 = toggleQuick(off, 'bass');
eq('one tap from off: bass up, the old preset does not come back with it', [b1.on, b1.bands, quickOn(b1, 'bass'), quickOn(b1, 'treble')], [true, [0, 0, 0, 0, 0], true, false]);
eq('about +6 dB of bass and +5 dB of treble a tap', [core.bassDb(QUICK_BASS).toFixed(1), core.trebleDb(QUICK_TREBLE).toFixed(1)], ['6.0', '5.0']);
const bt = toggleQuick(b1, 'treble');
eq('treble on its own, bass left as it is', [bt.bass, bt.treble, quickOn(bt, 'bass'), quickOn(bt, 'treble')], [QUICK_BASS, QUICK_TREBLE, true, true]);
const t2 = toggleQuick(bt, 'bass');
eq('bass off again, treble still on', [t2.bass, t2.treble, quickOn(t2, 'bass'), quickOn(t2, 'treble'), t2.on], [0, QUICK_TREBLE, false, true, true]);
eq('both off and nothing else shaped: the equaliser goes off', toggleQuick(t2, 'treble').on, false);
const living = withPreset({ ...off, on: true }, 'Living Room');
const lb = toggleQuick(living, 'bass');
eq('over a signature: lifted, then back to the signature\'s own bass', [lb.bass, toggleQuick(lb, 'bass').bass, toggleQuick(lb, 'bass').preset], [QUICK_BASS, 250, 'Living Room']);
const sup = withPreset({ ...off, on: true }, 'Super Bass');
eq('never lowers a stronger bass already set', [toggleQuick(sup, 'bass').bass, toggleQuick(toggleQuick(sup, 'bass'), 'bass').bass], [1000, 1000]);
eq('choosing a preset ends the quick boosts', [quickOn(withPreset(bt, 'Reference'), 'bass'), quickOn(withPreset(bt, 'Reference'), 'treble')], [false, false]);
eq('the volume boost is never touched', toggleQuick({ ...b1, boost: 300 }, 'bass').boost, 300);

console.log('\nthe phone mirrors it (AudioFx.java)');
const java = readFileSync('./android-overlay/app/src/main/java/com/sahrae/entertainment/AudioFx.java', 'utf8');
eq('same treble corner and ceiling', [/TREBLE_HZ = 5000\b/.test(java), /TREBLE_MAX_MB = 800\b/.test(java), core.TREBLE_HZ, core.TREBLE_MAX_DB], [true, true, 5000, 8]);
eq('same boost ceiling', [/BOOST_MAX_MB = 600\b/.test(java), BOOST_MAX_MB], [true, 600]);
eq('the treble reaches the phone\'s top bands, not its bass', [trebleAtMb(1000, 14000), trebleAtMb(1000, 60)], [710, 0]);
eq('the bass reaches the phone\'s low bands, not its treble', [core.bassAtMb(1000, 60), core.bassAtMb(1000, 14000)], [694, 0]);
eq('same bass corner and ceiling', [/BASS_HZ = 110\b/.test(java), /BASS_MAX_MB = 900\b/.test(java), core.BASS_HZ, core.BASS_MAX_DB], [true, true, 110, 9]);
// Android's BassBoost is off on the built-in speaker, so Bass + did nothing there (2026-12-05).
eq('bass is drawn into the equaliser\'s bands, not left to BassBoost', [/gainAt\(hz\) \+ bassAt\(hz\) \+ trebleAt\(hz\)/.test(java), /new BassBoost/.test(java)], [true, false]);
eq('the headroom the bands give up is put back after them', [/makeup = headroom;/.test(java), /loud\)\) \+ boost \+ makeup;/.test(java)], [true, true]);
const qb = readFileSync('./src/components/ui/QuickBoost.tsx', 'utf8');
eq('on the website, a song out of reach says so instead of doing nothing', /outOfReach && anyOn/.test(qb) && /!hifiAvailable\(\)/.test(qb), true);
const act = readFileSync('./android-overlay/app/src/main/java/com/sahrae/entertainment/MainActivity.java', 'utf8');
const eqTs = readFileSync('./src/services/eq.ts', 'utf8');
eq('the page sends treble and boost, and the app reads them', [/&treble=\$\{s\.treble \| 0\}&boost=\$\{s\.boost \| 0\}/.test(eqTs), /intParam\(u, "treble"\), intParam\(u, "boost"\)/.test(act)], [true, true]);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
