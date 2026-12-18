// The TV stays awake while music plays, and its menu along the top (owner, 2026-12-10).
// The resting screen and the music sleep timer were removed (owner, 2026-12-18).
// node --experimental-strip-types ambient-check.mjs --offline
import { existsSync, readFileSync } from 'node:fs';
import { keepAwake } from './src/services/keepAwake.ts';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log(`  FAIL ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
};

console.log('music on a TV');
eq('the TV stays awake while music plays, and only then', [keepAwake({ tv: true, playing: true }), keepAwake({ tv: true, playing: false }), keepAwake({ tv: false, playing: true })], [true, false, false]);

console.log('\nwired in');
const nav = readFileSync('./src/tv/spatialNavigation.ts', 'utf8');
eq('no resting screen, and no press is taken for one', [existsSync('./src/components/AmbientMusic.tsx'), /ambient/i.test(nav)], [false, false]);
const panel = readFileSync('./src/components/EqualizerPanel.tsx', 'utf8');
eq('the music sound panel has no sleep timer', /sleep/i.test(panel), false);
eq('Back with nothing open goes to the top menu', /if \(!top\) return backToMenu\(\);/.test(nav), true);
eq('the top menu draws its own focus, not the gold box', /if \(el\.closest\('\.tv-top'\)\) return false;/.test(nav), true);
const app = readFileSync('./src/App.tsx', 'utf8');
eq('the TV, laptops and tablets get the top menu; phones keep their tabs', /\(isTelevision\(\) \|\| wide\) && <TvTopNav/.test(app) && !/<Sidebar/.test(app), true);
eq('the keep-awake is on the TV only', /isTelevision\(\) && <MusicKeepAwake \/>/.test(app), true);
const top = readFileSync('./src/components/TvTopNav.tsx', 'utf8');
const ids = [...top.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
const sidebar = readFileSync('./src/components/Sidebar.tsx', 'utf8');
const sideIds = [...sidebar.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
eq('the top menu reaches every place the sidebar does', sideIds.filter((id) => !ids.includes(id) && id !== 'settings'), []);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
