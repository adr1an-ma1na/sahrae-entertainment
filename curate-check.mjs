/**
 * Sauti's curation (src/services/curate.ts): mixes built from artists, Daily
 * Mix grouping, and matching a song to its YouTube audio.
 *
 * Run: node --experimental-strip-types curate-check.mjs
 */
import { interleave, buildMix, clusterArtists, mixSubtitle, matchScore, bestMatch, songBase, isVersion, onePerSong, splitReleases, dealQueue, shuffled, onePerPlay, blendMood } from './src/services/curate.ts';

import { readFileSync } from 'node:fs';
import { raceLanes, within, stuckStep, stallStep, saysRefused, saysCut, cutStep } from './src/services/playRace.ts';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log(`  FAIL ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
};
let n = 0;
const tracks = (artistId, artist, count) => Array.from({ length: count }, (_, i) => ({ id: ++n, title: `${artist} song ${i + 1}`, artist, artistId, duration: 200 }));

console.log('\nmixes from artists');
const fally = tracks(1, 'Fally Ipupa', 10), ferre = tracks(2, 'Ferre Gola', 10), koffi = tracks(3, 'Koffi Olomide', 10);
const mix = interleave([fally, ferre, koffi], 9, 3);
eq('every artist takes turns', mix.slice(0, 3).map((t) => t.artist), ['Fally Ipupa', 'Ferre Gola', 'Koffi Olomide']);
eq('never the same artist twice running', mix.every((t, i) => i === 0 || t.artistId !== mix[i - 1].artistId), true);
eq('at most the cap per artist', Math.max(...[1, 2, 3].map((a) => interleave([fally, ferre, koffi], 30, 4).filter((t) => t.artistId === a).length)), 4);
const dup = [{ id: 900, title: 'Eloko Oyo', artist: 'Fally Ipupa', artistId: 1, duration: 230 }, { id: 901, title: 'Eloko Oyo (Live)', artist: 'Fally Ipupa', artistId: 1, duration: 260 }];
eq('a song once, however many versions', interleave([dup], 5).length, 1);
eq('one artist alone still makes a full list', interleave([fally], 5, 5).length, 5);

console.log('\na Daily Mix');
const daily = buildMix([fally], [ferre, koffi, tracks(4, 'Innoss B', 10), tracks(5, 'Werrason', 10)], 30);
eq('fifty-fifty is not the aim: about 40% familiar', Math.round(daily.filter((t) => t.artistId === 1).length / daily.length * 10) / 10 <= 0.4, true);
eq('discovery and familiar woven, not in blocks', daily.slice(0, 6).some((t) => t.artistId === 1), true);
eq('no artist twice running', daily.every((t, i) => i === 0 || t.artistId !== daily[i - 1].artistId), true);
eq('the subtitle names the artists it plays most', mixSubtitle([...fally.slice(0, 3), ...ferre.slice(0, 2), koffi[0], tracks(9, 'Other', 1)[0]]), 'Fally Ipupa, Ferre Gola, Koffi Olomide and more');

console.log('\ngrouping your artists into Daily Mixes');
const A = (id, name) => ({ id, name });
const picks = [A(1, 'Fally Ipupa'), A(2, 'Ferre Gola'), A(10, 'Burna Boy'), A(11, 'Wizkid'), A(20, 'Hillsong')];
const related = { 1: [2, 3, 4], 2: [1, 3], 10: [11, 12], 11: [10, 13], 20: [21] };
const groups = clusterArtists(picks, related);
eq('related artists share a mix', groups.map((g) => g.map((a) => a.id).sort((x, y) => x - y)), [[1, 2], [10, 11], [20]]);
eq('artists that share a neighbour share a mix', clusterArtists([A(1, 'a'), A(5, 'b')], { 1: [9], 5: [9] }).length, 1);
eq('never more than six mixes', clusterArtists(Array.from({ length: 10 }, (_, i) => A(100 + i, 'x' + i)), {}).length, 6);

console.log('\nmatching a song to its YouTube audio');
const song = { title: 'Eloko Oyo', artist: 'Fally Ipupa', duration: 225 };
eq('the official audio matches', bestMatch(song, [{ id: 'a', title: 'Eloko Oyo', artist: 'Fally Ipupa', duration: 226 }])?.id, 'a');
eq('the video with a longer title still matches', bestMatch(song, [{ id: 'b', title: 'Fally Ipupa - Eloko Oyo (Clip Officiel)', artist: 'Fally Ipupa', duration: 260 }])?.id, 'b');
eq('a different song by the same artist does not', bestMatch(song, [{ id: 'c', title: 'Mayday', artist: 'Fally Ipupa', duration: 210 }]), null);
eq('a karaoke version does not', bestMatch(song, [{ id: 'd', title: 'Eloko Oyo (Karaoke Version)', artist: 'Sing King', duration: 225 }]), null);
eq('a sped-up edit does not', matchScore(song, { id: 'e', title: 'Eloko Oyo sped up', artist: 'Fally Ipupa', duration: 180 }), 0);
eq('the closest of several wins', bestMatch(song, [
  { id: 'x', title: 'Eloko Oyo cover', artist: 'Someone', duration: 225 },
  { id: 'y', title: 'Eloko Oyo', artist: 'Fally Ipupa - Topic', duration: 224 },
  { id: 'z', title: 'Eloko', artist: 'Random', duration: 400 },
])?.id, 'y');
eq('nothing at all, no match', bestMatch(song, []), null);

console.log('\none song, whatever version');
eq('a remix is the song', songBase('Calm Down (Remix)'), songBase('Calm Down'));
eq('a dash tail is the song', songBase('Calm Down - Sped Up'), 'calm down');
eq('featured artists are the song', songBase('Inama feat. Fally Ipupa'), 'inama');
eq('a remix is a version', isVersion('Calm Down (Ian Asher Remix)'), true);
eq('a live take is a version', isVersion('Eastside (Live From Webster Hall)'), true);
eq('sped up is a version', isVersion('Calm Down - Sped Up'), true);
eq('a song named Live Your Life is not', isVersion('Live Your Life'), false);
eq('a featured artist is not a version', isVersion('Waah! (feat. Koffi Olomide)'), false);
eq('a film credit is not a version', isVersion('Hand That Feeds (From the Film Ballerina)'), false);

const versions = [{ title: 'Calm Down (Remix)' }, { title: 'Essence' }, { title: 'Calm Down' }, { title: 'Calm Down - Sped Up' }];
eq('each song once, the song itself in the first place', onePerSong(versions).map((t) => t.title), ['Calm Down', 'Essence']);

console.log('\na mood');
const moodTrack = (i, artist, title = `Song ${i}`) => ({ id: i, title, artist, artistId: artist.length * 100 + artist.charCodeAt(0), duration: 200 });
const moodA = Array.from({ length: 30 }, (_, i) => moodTrack(i, 'Rema'));
const moodB = Array.from({ length: 30 }, (_, i) => moodTrack(100 + i, `Artist ${String.fromCharCode(65 + i)}`, `Other ${i}`));
const moodC = [moodTrack(500, 'Tems', 'Free Mind (Remix)'), moodTrack(501, 'Tems', 'Free Mind Live'), moodTrack(502, 'Tems', 'Essence (Live)')];
const mood = blendMood([moodA, moodB, moodC], () => 0.5);
eq('no artist more than three times', mood.filter((t) => t.artist === 'Rema').length, 3);
eq('no remix or live take', mood.some((t) => /remix|\(live\)/i.test(t.title)), false);
eq('each song once', new Set(mood.map((t) => t.title)).size, mood.length);
eq('every playlist is heard', mood.some((t) => t.artist === 'Rema') && mood.some((t) => t.artist.startsWith('Artist')), true);
eq('nothing loaded, nothing returned', blendMood([[], []]), []);

console.log('\nshuffle');
const fifty = Array.from({ length: 50 }, (_, i) => ({ title: `Song ${i}`, artist: 'A' }));
const dealt = dealQueue(fifty, 7);
eq('fifty songs are fifty plays', dealt.length, 50);
eq('each song exactly once', new Set(dealt.map((t) => t.title)).size, 50);
eq('the chosen song plays first', dealt[0].title, 'Song 7');
eq('the order really changes', dealt.map((t) => t.title).join() !== fifty.map((t) => t.title).join(), true);
const copies = [{ title: 'Romeo', artist: 'Darassa' }, { title: 'Romeo (Remix)', artist: 'Darassa' }, { title: 'Essence', artist: 'Wizkid' }];
eq('two copies of a song are one play', dealQueue(copies, 0).length, 2);
eq('different songs with one title are both kept', onePerPlay([{ title: 'Hello', artist: 'Adele' }, { title: 'Hello', artist: 'Lionel Richie' }]).length, 2);
eq('shuffling keeps every item', shuffled([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);
// Every song is as likely as any other to be dealt first after the lead: a biased sort is not.
const firsts = Array(5).fill(0);
for (let i = 0; i < 5000; i++) firsts[shuffled([0, 1, 2, 3, 4])[0]]++;
eq('a fair deal', firsts.every((n) => n > 850 && n < 1150), true);

console.log('\nan artist\'s releases');
// Halsey's catalogue, as the catalogue lists it (title, type, fans).
const rel = (title, type, fans) => ({ title, type, fans });
const halsey = [
  rel('The Great Impersonator', 'album', 4562), rel('The Great Impersonator', 'album', 2528), rel('The Great Impersonator (Deluxe)', 'album', 1077),
  rel('If I Can’t Have Love, I Want Power', 'album', 19886), rel('If I Can’t Have Love, I Want Power (Extended)', 'album', 5335),
  rel('BADLANDS', 'album', 23732), rel('BADLANDS (Deluxe)', 'album', 118939), rel('BADLANDS (Live From Webster Hall)', 'album', 2691),
  rel('Manic', 'album', 18418), rel('Room 93', 'ep', 20703), rel('Bad At Love Remixes', 'ep', 3979), rel('Room 93: The Remixes', 'single', 3762),
  rel('Eastside', 'single', 45578), rel('Eastside (Acoustic)', 'single', 5393), rel('Alone', 'single', 5890), rel('Alone (Calvin Harris Remix)', 'single', 1659),
  rel('safeword', 'single', 489), rel('safeword', 'single', 6),
];
const { albums, singles } = splitReleases(halsey);
eq('each album once, most popular first', albums.map((r) => r.title), ['BADLANDS (Deluxe)', 'If I Can’t Have Love, I Want Power', 'Manic', 'The Great Impersonator']);
eq('the live edition of an album is that album', albums.some((r) => /Live/.test(r.title)), false);
eq('singles and EPs apart, most popular first', singles.map((r) => r.title), ['Eastside', 'Room 93', 'Alone', 'safeword']);
eq('no remix packages', [...albums, ...singles].some((r) => /remix/i.test(r.title)), false);

console.log('\npressing Play never waits on a slow server (owner, 2026-12-18)');
{
  const later = (v, ms) => () => new Promise((r) => setTimeout(() => r(v), ms));
  const never = () => new Promise(() => {});
  const timed = async (p) => { const t = performance.now(); const r = await p; return [r, performance.now() - t]; };
  const any = (a) => a || null, o = { headStartMs: 60, capMs: 300 };
  let asked = 0;
  eq('the first source answers: the second is not asked', [await raceLanes([later('a', 5), async () => { asked++; return 'b'; }], any, o), asked], [{ hit: 'a', answered: true }, 0]);
  const [r1, t1] = await timed(raceLanes([never, later('b', 5)], any, o));
  eq('the first hangs: the second is asked after its head start', [r1, t1 < 250], [{ hit: 'b', answered: true }, true]);
  const [r2, t2] = await timed(raceLanes([async () => { throw new Error('x'); }, later('b', 1)], any, { headStartMs: 5000, capMs: 9000 }));
  eq('the first fails: the second is asked at once', [r2, t2 < 1000], [{ hit: 'b', answered: true }, true]);
  const [r3, t3] = await timed(raceLanes([never, never], any, o));
  eq('nobody answers: over at the limit, and said to be unanswered', [r3, t3 < 1000], [{ hit: null, answered: false }, true]);
  eq('answered, but no such song', await raceLanes([later('', 1), later('', 1)], any, o), { hit: null, answered: true });
  eq('a late first answer still counts', await raceLanes([later('a', 100), never], any, o), { hit: 'a', answered: true });
  eq('a database call that hangs is given up', [await within(never(), 20), await within(Promise.resolve(3), 20), await within(Promise.reject(new Error('x')), 20)], [null, 3, null]);
  // Owner, 2026-12-29: "stops midway ... usually close to a minute".
  const sl = (stalledMs, tries, online = true) => stallStep({ stalledMs, tries, online });
  eq('a song that stops part-way: asked again, reloaded there, another upload, then said', [sl(2000, 0), sl(3600, 0), sl(5000, 1), sl(9100, 1), sl(18100, 2), sl(32100, 3), sl(99000, 4)], ['wait', 'seek', 'wait', 'reload', 'other', 'giveup', 'wait']);
  eq('offline: it waits for the connection', sl(60000, 0, false), 'wait');
  const st = (x) => stuckStep({ state: -1, stuckMs: 9000, nudged: true, reloads: 0, ...x });
  eq('a song that sits unstarted: nudged, reloaded twice, then said', [st({ stuckMs: 1000, nudged: false }), st({ stuckMs: 4000, nudged: false }), st({ stuckMs: 4000 }), st({}), st({ reloads: 2 })], ['wait', 'nudge', 'wait', 'reload', 'giveup']);
  eq('playing, paused, ended or downloading is left alone', [1, 2, 0, 3].map((state) => st({ state })), ['wait', 'wait', 'wait', 'wait']);
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  eq('a song nobody could look up is kept, and said on screen', [/if \(!yt && !answered\)/.test(src('./src/hooks/useMusic.tsx')), src('./src/components/MusicPlayer.tsx').includes('{playbackError ||')], [true, true]);
  eq('the last song has no say while the next is looked up', src('./src/hooks/useMusic.tsx').includes("if (loadedIdRef.current?.startsWith('dz:')) return;"), true);
  const info = (o) => ({ event: 'infoDelivery', info: { playerState: -1, videoData: { video_id: 'x', ...o } } });
  eq('YouTube refusing a song is noticed, with an error or without', [saysRefused({ event: 'onError', info: 150 }, 'x'), saysRefused(info({ errorCode: 'auth' }), 'x')], [true, true]);
  eq('YouTube cutting a song off part-way is noticed, and is not a refusal', [saysCut(info({ errorCode: 'ump.spsrejectfailure' }), 'x'), saysRefused(info({ errorCode: 'ump.spsrejectfailure' }), 'x'), saysCut(info({ errorCode: 'auth' }), 'x'), saysCut(info({ errorCode: 'ump.spsrejectfailure' }), 'y'), saysCut(null, 'x')], [true, false, false, false, false]);
  eq('a cut-off song starts afresh twice, then from another upload', [0, 1, 2, 3].map(cutStep), ['reload', 'reload', 'other', 'leave']);
  eq('other news is not a refusal', [saysRefused(info({ errorCode: null }), 'x'), saysRefused(info({ errorCode: 'auth' }), 'y'), saysRefused({ event: 'onError', info: 5 }, 'x'), saysRefused({ event: 'onReady', info: null }, 'x'), saysRefused(null, 'x')], [false, false, false, false, false]);
  eq('an outage is not remembered as a missing song', src('./src/services/resolveYt.ts').includes('if (hit || (answered && !not)) remember('), true);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
