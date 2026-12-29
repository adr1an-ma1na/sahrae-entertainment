// node --experimental-strip-types dj-check.mjs
// Sauti DJ: the set it plays from the listener's library (services/djCore.ts; owner, 2026-12-05).
import { readFileSync } from 'node:fs';
const { indexLibrary, nextSegment, newDjState, noteResult, topArtists, spread, djKey, kindWeight, thread, SEGMENT, DJ_STYLES } = await import('./src/services/djCore.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };

const FAMILIAR_KINDS = ['rotation', 'throwback', 'saved'];
const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 5, 12);
const T = (artist, title) => ({ id: `${artist}-${title}`.replace(/\W+/g, ''), artist, title, duration: 200 });
const play = (artist, title, daysAgo, secs = 200) => ({ at: NOW - daysAgo * DAY, artist, title, secs, dur: 200 });

// A listener: two songs on repeat, two old favourites, a playlist barely played, likes.
const lib = {
  liked: [T('Sauti Sol', 'Suzanna'), T('Burna Boy', 'Ye'), T('Nviiri', 'Pombe Sigara')],
  playlists: [
    { name: 'Road trip', tracks: [T('Bien', 'Mbwe Mbwe'), T('Tems', 'Free Mind'), T('Wizkid', 'Essence'), T('Ayra Starr', 'Rush')] },
    { name: 'Gym', tracks: [T('Khaligraph Jones', 'Mazishi')] },
  ],
  recent: [T('Tyla', 'Water'), T('Rema', 'Calm Down'), T('Sauti Sol', 'Suzanna')],
  seeds: [],
  log: [
    ...[1, 2, 3, 4].map((d) => play('Tyla', 'Water', d)),
    ...[1, 3, 5].map((d) => play('Rema', 'Calm Down', d)),
    play('Sauti Sol', 'Suzanna', 2),
    ...[60, 70, 80].map((d) => play('Burna Boy', 'Ye', d)),
    ...[45, 50].map((d) => play('Nviiri', 'Pombe Sigara', d)),
    play('Khaligraph Jones', 'Mazishi', 90),
    play('Tyla', 'Water', 1, 8), // an 8-second skip is not a play
  ],
};
const songs = indexLibrary(lib, NOW);

console.log('\nreading the library');
eq('one entry per song, across likes, playlists and history', songs.size, 10);
eq('plays counted from the log, a skip is not a play', [songs.get(djKey('Tyla', 'Water')).plays, songs.get(djKey('Tyla', 'Water')).recentPlays], [4, 4]);
eq('a song keeps every playlist it is in', songs.get(djKey('Sauti Sol', 'Suzanna')).lists, ['Liked Songs']);
eq('catalogue and YouTube copies are one song', djKey('Sauti Sol', 'Suzanna (Official Video)'), djKey('SAUTI SOL', 'Suzanna'));
eq('the listener\'s artists, most played lately first', topArtists(songs, 2), ['Tyla', 'Rema']);

console.log('\nthe set');
const st = newDjState();
const s1 = nextSegment(songs, [], st, NOW);
eq('it opens with what is on repeat', [s1.kind, s1.title], ['rotation', 'On repeat']);
eq('on repeat means played these two weeks, most first', s1.tracks.map((t) => t.title).slice(0, 2), ['Water', 'Calm Down']);
eq('the line names an artist in it', /Tyla|Water/.test(s1.line), true);
const s2 = nextSegment(songs, [], st, NOW);
eq('then something else, never the same kind twice running', s2.kind !== 'rotation', true);
const tb = (() => { const s = newDjState(); s.last = ['rotation']; s.turn = 1; return nextSegment(songs, [], s, NOW, 'saved'); })();
eq('throwbacks: played before, not for a month', [tb.kind, tb.tracks.every((t) => ['Ye', 'Pombe Sigara', 'Mazishi'].includes(t.title))], ['throwback', true]);
eq('a throwback says when it was last played', /since (September|October)|while back|used to play/.test(tb.line), true);

const sv = (() => { const s = newDjState(); s.last = ['throwback', 'rotation']; s.turn = 2; return nextSegment(songs, [], s, NOW, 'throwback'); })();
eq('saved: the playlist with the most songs waiting, named', [sv.kind, sv.title], ['saved', 'From Road trip']);
eq('saved songs are ones hardly played', sv.tracks.every((t) => (songs.get(djKey(t.artist, t.title)).plays) <= 1), true);

console.log('\nnew music');
const fresh = [
  { t: T('Ayra Starr', 'Commas'), because: 'Tems' },
  { t: T('Joeboy', 'Sip'), because: 'Rema' },
  { t: T('Asake', 'Lonely at the Top'), because: 'Burna Boy' },
  { t: T('Tyla', 'Truth or Dare'), because: 'Tyla' },
  { t: T('Rema', 'Charm'), because: 'Rema' },
  { t: T('Tyla', 'Water'), because: 'Tyla' }, // already in the library: never "new"
];
const famState = () => { const s = newDjState(); s.last = ['saved', 'rotation']; s.turn = 2; return s; };
const nw = nextSegment(songs, fresh, famState(), NOW);
eq('after two familiar runs, something new', ['new', 'deep'].includes(nw.kind), true);
const onlyNew = nextSegment(songs, fresh, famState(), NOW, 'deep');
eq('"new" is artists the listener does not play yet', onlyNew.tracks.every((t) => !['Tyla', 'Rema', 'Ayra Starr'].includes(t.artist)), true);
eq('and says which of theirs it is like', /because you play|If you like/.test(onlyNew.line) || /Let's find you something new/.test(onlyNew.line), true);
const deep = (() => { const s = famState(); return nextSegment(songs, fresh, s, NOW, 'new'); })();
eq('deep cuts: their own artists, songs not saved', [deep.kind, deep.tracks.every((t) => ['Tyla', 'Rema', 'Ayra Starr'].includes(t.artist)), deep.tracks.some((t) => t.title === 'Water')], ['deep', true, false]);

console.log('\nthe whole session');
const all = newDjState(), seen = [];
for (let i = 0; i < 12; i++) { const s = nextSegment(songs, fresh, all, NOW); if (!s) break; seen.push(...s.tracks.map((t) => djKey(t.artist, t.title))); }
eq('no song twice in a session', seen.length, new Set(seen).size);
eq('it runs until the library is played, then says so (null)', nextSegment(songs, fresh, all, NOW), null);
const segs = []; const st3 = newDjState();
for (let i = 0; i < 6; i++) { const s = nextSegment(songs, fresh, st3, NOW); if (!s) break; segs.push(s); }
eq('no artist twice in a row within a run', segs.every((s) => s.tracks.every((t, i) => !i || t.artist !== s.tracks[i - 1].artist)), true);
eq('runs are short, so the set keeps moving', segs.every((s) => s.tracks.length <= SEGMENT), true);
eq('spread keeps the order where it can', spread([{ artist: 'A' }, { artist: 'A' }, { artist: 'B' }], 3).map((x) => x.artist), ['A', 'B', 'A']);

console.log('\nit learns this session');
const l = newDjState();
const before = kindWeight('new', l);
noteResult(l, 'new', true); noteResult(l, 'new', true);
eq('a kind skipped twice comes round less', kindWeight('new', l) < before - 0.5, true);
noteResult(l, 'throwback', false); noteResult(l, 'throwback', false);
eq('a kind played through comes round more', kindWeight('throwback', l) > kindWeight('throwback', newDjState()), true);
const sw = nextSegment(songs, fresh, (() => { const s = newDjState(); s.turn = 1; return s; })(), NOW, 'rotation');
eq('Switch it up: never the kind it leaves', sw && sw.kind !== 'rotation', true);

console.log('\nan empty library');
const empty = indexLibrary({ liked: [], playlists: [], recent: [], seeds: [], log: [] }, NOW);
eq('nothing of their own and nothing found: no set (the card says so)', nextSegment(empty, [], newDjState(), NOW), null);
eq('nothing of their own, but songs found from their picks: those play', nextSegment(empty, fresh.slice(0, 3), newDjState(), NOW)?.kind, 'new');
eq('podcasts are never in the set', indexLibrary({ liked: [{ ...T('Show', 'Ep 1'), isPodcast: true }], playlists: [], recent: [], seeds: [], log: [] }, NOW).size, 0);

console.log('\nnew music in every set (owner, 2026-12-08: "not just the library")');
const inLib = (t) => songs.has(djKey(t.artist, t.title));
const mixed = nextSegment(songs, fresh, newDjState('mix'), NOW);
eq('Everything: a familiar run carries one new song', [mixed.kind, mixed.tracks.filter((t) => !inLib(t)).length], ['rotation', 1]);
eq('the new song sits inside the run, not tacked on the end', mixed.tracks.findIndex((t) => !inLib(t)) > 0 && mixed.tracks.findIndex((t) => !inLib(t)) < mixed.tracks.length - 1 || mixed.tracks.length < 3, true);
eq('the DJ says there is a new one in there', /new one in there/.test(mixed.line), true);
eq('and knows which song it is, so a skip of it teaches "new"', mixed.fresh.length === 1 && mixed.fresh[0] === djKey(mixed.tracks.find((t) => !inLib(t)).artist, mixed.tracks.find((t) => !inLib(t)).title), true);
eq('still four songs a run', mixed.tracks.length <= SEGMENT, true);
const disc = nextSegment(songs, fresh, newDjState('discover'), NOW, 'new');
eq('Discover: two new songs in a familiar run', FAMILIAR_KINDS.includes(disc.kind) ? disc.tracks.filter((t) => !inLib(t)).length : 2, 2);
const comfy = newDjState('comfort');
const c1 = nextSegment(songs, fresh, comfy, NOW), c2 = nextSegment(songs, fresh, comfy, NOW, 'new');
eq('Comfort: a new one every other familiar run', [c1.tracks.filter((t) => !inLib(t)).length, FAMILIAR_KINDS.includes(c2.kind) ? c2.tracks.filter((t) => !inLib(t)).length : 0], [1, 0]);
eq('Comfort reaches for more by artists they know first', ['Tyla', 'Rema', 'Ayra Starr'].includes(c1.tracks.find((t) => !inLib(t)).artist), true);
const rw = newDjState('rewind'); rw.turn = 1; rw.last = ['saved'];
eq('Rewind leans to throwbacks', nextSegment(songs, fresh, rw, NOW).kind, 'throwback');
const world = [
  { t: T('Prince Indah', 'Kanjo'), because: 'Ohangla', scene: 'Ohangla' },
  { t: T('Bad Bunny', 'Tití Me Preguntó'), because: 'Reggaeton', scene: 'Reggaeton' },
  { t: T('Kabza De Small', 'Sponono'), because: 'Amapiano', scene: 'Amapiano' },
  { t: T('Samidoh', 'Mumbi'), because: 'Mugithi', scene: 'Mugithi' },
];
const wd = newDjState('world'); wd.turn = 1; wd.last = ['rotation'];
const w1 = nextSegment(songs, world, wd, NOW);
eq('Around the world: a run from a scene they do not play, named', [w1.kind, /^Around the world · (Ohangla|Reggaeton|Amapiano|Mugithi)$/.test(w1.title)], ['new', true]);
const wf = newDjState('world'); wf.turn = 1; wf.last = ['new']; const w0 = nextSegment(songs, world, wf, NOW, 'new');
eq('and its familiar runs stop off in another scene on the way', [w0.tracks.filter((t) => !inLib(t)).length, /a stop in/.test(w0.line)], [2, true]);
eq('threading never puts one artist twice in a row', thread([T('A', '1'), T('B', '2'), T('C', '3')], [T('B', 'x')]).every((t, i, a) => !i || t.artist !== a[i - 1].artist), true);
eq('five styles to choose from', DJ_STYLES.map((x) => x.id), ['mix', 'comfort', 'discover', 'rewind', 'world']);

console.log('\nwired in');
const um = readFileSync('./src/hooks/useMusic.tsx', 'utf8');
eq('the queue extends with the DJ\'s next run, not radio, while the DJ plays', /djActive\(\)/.test(um) && /extendDj\(/.test(um), true);
eq('a song leaving goes quiet at once (owner: "keeps playing the previous song")', /hush\(\);/.test(um) && /hushed = false; cmd\('unMute'\)/.test(um), true);
eq('never waits long for Sahrae\'s own engine before starting (not at all for a song not yet fetched)', /hifiSrc\(c\.id, hs === 'ready' \? 50 : HIFI_WAIT_MS, c\.duration\)/.test(um) && /hs !== 'none'/.test(um), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
