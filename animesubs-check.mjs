// node --experimental-strip-types animesubs-check.mjs
// Owner, 2026-12-29: anime in Japanese needs English subtitles that match the speech.
import { readFileSync } from 'node:fs';
import { needsSeasons, seasonGroupId, slotIn, runningNumber, namesAnother, pickAnimeSubs } from './src/services/animeSubs.ts';
import { parseCues, bestCues } from './src/services/openSubs.ts';
import { readShift, saveShift, shiftLabel, SHIFTS, ANIME_SUB_SERVERS } from './src/services/trackPrefs.ts';
let pass = 0, fail = 0;
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n, JSON.stringify(a), '!=', JSON.stringify(b)); } };

console.log('\nthe right episode');
const bc = [{ season_number: 0, episode_count: 2 }, { season_number: 1, episode_count: 170 }, { season_number: 2, episode_count: 26 }];
const run = (s, a, n) => Array.from({ length: n }, (_, i) => ({ season_number: s, episode_number: a + i }));
const group = { groups: [{ order: 0, episodes: run(0, 1, 2) }, { order: 1, episodes: run(1, 1, 51) }, { order: 2, episodes: run(1, 52, 51) }, { order: 3, episodes: run(1, 103, 52) }, { order: 4, episodes: run(1, 155, 16) }, { order: 5, episodes: run(2, 1, 26) }] };
eq('one long run needs seasons, ordinary seasons do not', [needsSeasons(bc), needsSeasons([{ season_number: 1, episode_count: 26 }, { season_number: 2, episode_count: 11 }])], [true, false]);
eq('Black Clover 1x52, 1x120, 1x170, 2x1', [[1, 52], [1, 120], [1, 170], [2, 1]].map(([s, e]) => slotIn(group, s, e)), [{ s: 2, e: 1 }, { s: 3, e: 18 }, { s: 4, e: 16 }, { s: 5, e: 1 }]);
eq('nothing known, nothing claimed', [slotIn(null, 1, 1), slotIn(group, 9, 9)], [null, null]);
eq('"Seasons" before TVDB, one-part lists refused', [seasonGroupId([{ id: 'a', name: 'Absolute', group_count: 1 }, { id: 't', name: 'TVDB Order', group_count: 18 }, { id: 's', name: 'Seasons', group_count: 6 }]), seasonGroupId([{ id: 'a', name: 'Seasons', group_count: 1 }])], ['s', null]);
eq('running number', [runningNumber(bc, 1, 52), runningNumber(bc, 2, 1)], [52, 171]);
const slots = [{ s: 2, e: 1 }, { s: 1, e: 52 }];
eq('file names of this episode kept', ['S01E52 - Black Clover.srt', 'Black Clover - S02E01.en.srt', '[Crunchyroll] Black Clover S02E52 X.srt', 'Black Clover - 52 .720p.srt', 'no number.srt'].map((n) => namesAnother(n, slots, 52)), [false, false, false, false, false]);
eq('and of another refused', ['Black Clover S02E07.srt', 'Black Clover - 53 [720p].srt'].map((n) => namesAnother(n, slots, 52)), [true, true]);

console.log('\nthe files');
const f = (n, lang, name) => ({ url: `https://subs5.strem.io/${n}`, lang, subtitleFileName: name });
const got = pickAnimeSubs([{ subtitles: [f(1, 'eng', 'Black.Clover.S01e01.Dubbed.Hdtv.srt'), f(2, 'eng', 'S01E01 - Asta.srt'), f(3, 'spa', 'x.srt'), f(4, 'eng', 'Black.Clover.S01E01.WEBRip.Netflix.en.srt'), f(5, 'eng', 'S01E09.srt')] }, null], [{ s: 1, e: 1 }], 1);
eq('every English file for the episode, not the dub\'s', got.map((x) => [x.label, x.alts?.map((u) => u.slice(-1)).join('')]), [['English', '24'], ['Spanish', undefined]]);
eq('the dub\'s when it is all there is', pickAnimeSubs([{ subtitles: [f(1, 'eng', 'S01e01.Dubbed.srt')] }], [{ s: 1, e: 1 }], 1)[0].alts.length, 1);
eq('nothing found', pickAnimeSubs([null, null], slots, 52), []);

console.log('\ntiming, and where it starts');
const box = {}; const store = { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v; } };
saveShift('tv-1-vidfast', -10, store); saveShift('tv-2-vidlink', 5, store);
eq('kept per title and server', [readShift('tv-1-vidfast', store), readShift('tv-1-vidlink', store)], [-10, 0]);
saveShift('tv-1-vidfast', 0, store);
eq('back to as made', [readShift('tv-1-vidfast', store), JSON.parse(box['sahrae.subshift.v1']).length], [0, 1]);
eq('said plainly', [shiftLabel(-5), shiftLabel(0), shiftLabel(20), SHIFTS.includes(0)], ['0.5s earlier', 'As made', '2s later', true]);
const ids = JSON.parse(readFileSync('./src/data/servers.json', 'utf8')).servers.map((s) => s.id);
eq('the anime servers are in the pool', ANIME_SUB_SERVERS.every((i) => ids.includes(i)), true);
console.log('\nthe cut');
const cues = (last) => parseCues('WEBVTT\n\n1\n00:01.000 --> 00:02.500\nHi {\\an8}there\n\n2\n00:' + last + ',000 --> 00:' + last + ',900\nEnd');
eq('lines read', cues('23:46')[0], [1, 2.5, 'Hi there']);
eq('23:54 video: the 23:46 file, not the 21:55 one; 23:34 video: the 23:30 one', [bestCues([cues('21:55'), cues('23:46')], 1434)[1][0], bestCues([cues('23:46'), cues('23:30')], 1414)[1][0]], [1426, 1410]);
eq('near enough, the first stays; none is none', [bestCues([cues('23:44'), cues('23:46')], 1434)[1][0], bestCues([], 1434)], [1424, []]);

console.log('\nSahrae\'s own player (phone and TV apps)');
const cp = readFileSync('./src/components/CleanPlayer.tsx', 'utf8'), pm = readFileSync('./src/components/PlayerModal.tsx', 'utf8');
eq('it is given the subtitles, and offers the ones the stream has not got', pm.includes('ownSubs={ownSubs}') && cp.includes('...extra.map('), true);
eq('no English file: the server\'s own page plays instead', pm.includes("subsFirst === 'none'"), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
