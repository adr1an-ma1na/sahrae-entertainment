// Writes sahrae-build.json into the APK: the id of its native part and where it
// looks for updates (Updater.java).
//   node .github/scripts/update-stamp.mjs phone|tv <branch>
//
// The "shell" id covers everything that is not the app's pages. While it stays
// the same, an installed app updates by swapping its pages; when it changes,
// the app installs the whole APK. The ad lists fetched by CI are left out, or
// every build would ask for a reinstall.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const [variant, branch] = process.argv.slice(2);
if (!['phone', 'tv'].includes(variant) || !branch) { console.error('usage: update-stamp.mjs phone|tv <branch>'); process.exit(1); }

const tracked = execFileSync('git', ['ls-files', 'android-overlay', 'assets', 'capacitor.config.ts',
  `.github/workflows/android${variant === 'tv' ? '-tv' : ''}.yml`, ...(variant === 'tv' ? ['.github/scripts/tv-variant.cjs'] : [])], { encoding: 'utf8' })
  .split('\n').filter(Boolean).sort();
const h = createHash('sha256');
// As committed, so an icon rebuilt by CI does not count as a change.
for (const f of tracked) { h.update(f + '\0'); h.update(execFileSync('git', ['show', `HEAD:${f}`], { maxBuffer: 1 << 26 })); }
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
for (const p of Object.keys(lock).filter((k) => /^node_modules\/@capacitor\//.test(k)).sort()) h.update(`${p}@${lock[p].version}\n`);
const shell = h.digest('hex').slice(0, 16);

const main = `update-${variant}`;
const test = `test-update-${variant}-${branch.replaceAll('/', '-')}`;
// A test build also follows the real channel, so it rejoins everyone once its work is merged.
const channels = branch === 'main' ? [main] : [test, main];

mkdirSync('android/app/src/main/assets', { recursive: true });
writeFileSync('android/app/src/main/assets/sahrae-build.json', JSON.stringify({ shell, channels }));
console.log({ shell, channels, files: tracked.length });
