// node --experimental-strip-types beat-check.mjs
// The tempo Now Playing's colours move to (services/beatCore.ts; owner, 2026-12-05).
const { onsetEnvelope, tempoFrom, pulseAt, lowEnergy, liveBeat, HOP } = await import('./src/services/beatCore.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };

// A rhythm of known speed: a decaying kick on every beat, hats between, and noise under it.
let seed = 0x9e3779b9; const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296 - 0.5; };
function song(bpm, sec = 30, sr = 22050, swing = 0) {
  const s = new Float32Array(sec * sr); const beat = 60 / bpm;
  for (let i = 0; i < s.length; i++) s[i] = rnd() * 0.04;
  for (let t = 0.13, k = 0; t < sec; t += beat, k++) {
    const at = Math.floor((t + (k % 2 ? swing : 0)) * sr);
    for (let j = 0; j < sr * 0.12 && at + j < s.length; j++) s[at + j] += Math.sin(2 * Math.PI * 55 * j / sr) * Math.exp(-j / (sr * 0.03)) * 0.9;
    const off = Math.floor((t + beat / 2) * sr);
    for (let j = 0; j < sr * 0.03 && off + j < s.length; j++) s[off + j] += rnd() * 0.35 * Math.exp(-j / (sr * 0.006));
  }
  return { s, sr };
}
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol || Math.abs(a - b * 2) <= tol * 2 || Math.abs(a - b / 2) <= tol;
console.log('\ntempo from sound');
for (const bpm of [78, 96, 100, 112, 120, 128, 140, 160]) {
  const { s, sr } = song(bpm);
  const got = tempoFrom(onsetEnvelope(s), HOP / sr);
  eq(`${bpm} beats a minute: read ${got}`, near(got, bpm), true);
}
const lazy = song(104, 30, 22050, 0.04);
eq('a swung rhythm (afrobeats) still reads near its tempo', near(tempoFrom(onsetEnvelope(lazy.s), HOP / lazy.sr), 104, 3), true);
const hush = new Float32Array(22050 * 30); for (let i = 0; i < hush.length; i++) hush[i] = rnd() * 0.02;
eq('noise with no beat: no tempo, so nothing pretends to pulse', tempoFrom(onsetEnvelope(hush), HOP / 22050), 0);
eq('too short to tell: no tempo', tempoFrom(onsetEnvelope(new Float32Array(22050)), HOP / 22050), 0);

console.log('\nthe pulse');
eq('full on the beat, falling away before the next', [pulseAt(0, 120).toFixed(2), pulseAt(0.25, 120) < 0.15, pulseAt(0.5, 120).toFixed(2)], ['1.00', true, '1.00']);
eq('no tempo, no pulse', pulseAt(3, 0), 0);
const bins = new Uint8Array(256); for (let i = 0; i < 6; i++) bins[i] = 255;
eq('the low end, from an analyser', lowEnergy(bins, 44100, 512, 160) > 0.9, true);
let avg = 0.1, hits = 0, last = -1000;
for (let ms = 0; ms < 4000; ms += 16) { const lvl = ms % 500 < 40 ? 0.6 : 0.12; const r = liveBeat(lvl, avg, ms - last); avg = r.avg; if (r.hit) { hits++; last = ms; } }
eq('live: one beat for each kick, 8 in 4 s at 120 a minute', hits, 8);

// The owner asked for no moving lights behind a playing song (2026-12-05); Video mode's visualiser keeps them.
const { readFileSync } = await import('node:fs');
eq('Song mode has no beat lights', /BeatGlow/.test(readFileSync('./src/components/MusicPlayer.tsx', 'utf8')), false);
eq('the Video mode visualiser keeps its light', /<BeatGlow/.test(readFileSync('./src/components/SongVideoStage.tsx', 'utf8')), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
