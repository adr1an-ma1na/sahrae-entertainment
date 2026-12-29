// Updates from inside Sahrae (owner, 2026-12-12).
// node --experimental-strip-types update-check.mjs --offline
import { readFileSync } from 'node:fs';
import { webStep, mayPrompt, mayMention, LATER_MS, sizeLabel, problemText, GIVE_UP_MS, PROMPT_WINDOW_MS } from './src/services/updateCore.ts';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log(`  FAIL ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
};
const now = 1_000_000_000_000;

console.log('the website offers an update only when there is one');
eq('same build: nothing', webStep('a', 'a', null, now), null);
eq('a newer build: offered', webStep('a', 'b', null, now), 'soft');
eq('a local build never asks', [webStep('dev', 'b', null, now), webStep('a', 'dev', null, now)], [null, null]);
eq('a strange answer is not an update', [undefined, null, 5, '', {}].map((x) => webStep('a', x, null, now)), [null, null, null, null, null]);
eq('it did not take: the old copy is cleared', webStep('a', 'b', { build: 'b', times: 1, at: now - 1000 }, now), 'hard');
eq('twice in vain: it never goes round and round', webStep('a', 'b', { build: 'b', times: 2, at: now - 1000 }, now), null);
eq('but it is offered again later', webStep('a', 'b', { build: 'b', times: 2, at: now - GIVE_UP_MS - 1 }, now), 'soft');
eq('and the build after it at once', webStep('a', 'c', { build: 'b', times: 2, at: now - 1000 }, now), 'soft');

console.log('asked as Sahrae opens, never in the middle of something');
eq('just opened', mayPrompt(now, now + 1500, false), true);
eq('well into it', mayPrompt(now, now + PROMPT_WINDOW_MS + 1, false), false);
eq('something is playing', mayPrompt(now, now + 1500, true), false);

eq('a new app to download is mentioned once a day', [mayMention(null, 5, now), mayMention({ build: 5, at: now - 1000 }, 5, now), mayMention({ build: 5, at: now - LATER_MS - 1 }, 5, now)], [true, false, true]);
eq('a newer app is mentioned even if another was today', mayMention({ build: 5, at: now - 1000 }, 6, now), true);

console.log('words');
eq('sizes', [sizeLabel(0), sizeLabel(400_000), sizeLabel(3_400_000), sizeLabel()], ['', 'Less than 1 MB', 'About 3 MB', '']);
eq('each problem has its own words', new Set(['space', 'install', 'cancelled', 'bad', 'network', 'stuck'].map((p) => problemText(p, true))).size, 6);

console.log('the parts agree');
const read = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const java = read('android-overlay/app/src/main/java/com/sahrae/entertainment/Updater.java');
const pub = read('.github/scripts/publish-update.sh');
for (const k of ['app', 'build', 'shell', 'tag', 'web', 'webSha', 'webBytes', 'apk', 'apkBytes']) eq(`the note has ${k}, and the app reads it`, [pub.includes(`"${k}":`), java.includes(`"${k}"`)], [true, true]);
eq('the note is checked against the app\'s own certificate', /initVerify\(ownKey\(c\)\)/.test(java), true);
eq('the note goes up after its files', pub.indexOf('"$OUT/update.txt" --clobber') > pub.indexOf('"$OUT/$APKNAME" --clobber'), true);
const main = read('android-overlay/app/src/main/java/com/sahrae/entertainment/MainActivity.java');
eq('updated pages are chosen before the app starts', main.indexOf('Updater.pagesAtStart(') < main.indexOf('super.onCreate(savedInstanceState)') && main.includes('Updater.pagesAtStart('), true);
eq('the guard against leaving the page lets an update through', /onJsBeforeUnload[^}]*if \(sSwapping\) \{ result\.confirm\(\)/.test(main), true);
eq('the shell answers /__update', main.includes('path.startsWith("/__update")'), true);
eq('Sahrae does not ask to install apps', [read('android-overlay/app/src/main/AndroidManifest.xml').includes('REQUEST_INSTALL_PACKAGES'), java.includes('package-archive')], [false, false]);
for (const [f, v, id] of [['android', 'phone', 'com.sahrae.entertainment'], ['android-tv', 'tv', 'com.sahrae.entertainment.tv']]) {
  const y = read(`.github/workflows/${f}.yml`);
  eq(`${v}: stamped before it is built, published after`, [y.includes(`update-stamp.mjs ${v} `), y.includes(`publish-update.sh ${v} ${id} \${{ github.run_number }}`), y.indexOf('update-stamp.mjs') < y.indexOf('assembleDebug'), y.indexOf('publish-update.sh') > y.indexOf('assembleRelease')], [true, true, true, true]);
}
const gate = read('src/components/UpdateGate.tsx');
eq('a failed update never locks anyone out', gate.includes('Open Sahrae without updating'), true);
eq('the website says which build it is', read('vite.config.ts').includes("fileName: 'version.json'"), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
