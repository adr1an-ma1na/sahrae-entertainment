// node --experimental-strip-types sauti-check.mjs
// The music features of 2026-12-05: Video mode's music video, Party Mode, Move from
// Spotify, the soundtrack bridge, and "Your month in Sauti". Pure parts, run alone.
const { pickMusicVideo, musicVideoScore } = await import('./src/services/musicVideo.ts');
const { validAdd, validSong, validNow, mayAdd, cleanName, MAX_WAITING, ADD_GAP_MS } = await import('./src/services/partyCore.ts');
const { parseSpotifyLinks, parseEmbed, parseCsv, searchFor, pickCatalogue, leadArtist } = await import('./src/services/spotifyImport.ts');
const { soundtrackOf, pickSoundtrack, byYear } = await import('./src/services/soundtrack.ts');
const { addPlay, monthRecap, recapMonthFor, shareText, counts, KEEP_DAYS } = await import('./src/services/recapCore.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };

console.log('\nVideo mode: the song\'s own music video');
const song = { title: 'Suzanna', artist: 'Sauti Sol', duration: 231 };
const vids = [
  { id: 'lyr', title: 'Sauti Sol - Suzanna (Lyrics)', artist: 'Lyrics Hub', duration: 231 },
  { id: 'liv', title: 'Sauti Sol - Suzanna (Live at Koroga)', artist: 'Sauti Sol', duration: 260 },
  { id: 'mv', title: 'Sauti Sol - Suzanna (Official Music Video)', artist: 'Sauti Sol', duration: 262 },
  { id: 'cov', title: 'Suzanna cover by Amani', artist: 'Amani', duration: 228 },
];
eq('the official video, not the lyric video, live take or cover', pickMusicVideo(song, vids)?.id, 'mv');
eq('a video much shorter than the song is not it', musicVideoScore(song, { id: 'x', title: 'Sauti Sol - Suzanna (Official Video)', artist: 'Sauti Sol', duration: 120 }), 0);
eq('another artist\'s song of the same name is not it', pickMusicVideo(song, [{ id: 'o', title: 'Suzanna (Official Video)', artist: 'Someone Else', duration: 240 }]), null);
eq('a song whose own title says "Live" can still have its video', pickMusicVideo({ title: 'Live Your Life', artist: 'T.I.', duration: 338 }, [{ id: 'v', title: 'T.I. - Live Your Life (Official Video) ft. Rihanna', artist: 'T.I.', duration: 350 }])?.id, 'v');
eq('nothing close enough: null', pickMusicVideo(song, vids.filter((v) => v.id !== 'mv')), null);
// The search as it came on 2026-12-05: a re-upload that says "Official Video" louder than the real one.
eq('the artist\'s own channel over a re-upload that says "Official"', pickMusicVideo(song, [
  { id: 'fan', title: 'Sauti Sol   Suzanna Official Video Full HD', artist: 'megan drillz', duration: 237 },
  { id: 'real', title: 'Sauti Sol - Suzanna (Official Video) SMS [SKIZA 9935604] TO 811', artist: 'Sauti Sol', duration: 237, verified: true },
  { id: 'week', title: 'Sauti Sol - Suzanna (Youtube Black Africa Creator Week Celebration)', artist: 'Sauti Sol', duration: 313, verified: true },
])?.id, 'real');
{
  // Owner, 2026-12-29: "some songs have videos but ... it ends showing a visualizer".
  const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const { musicVideoFor, knownVideo, rankMusicVideos } = await import('./src/services/musicVideo.ts');
  const mv = { id: 'mv', title: 'Sauti Sol - Suzanna (Official Video)', artist: 'Sauti Sol', duration: 235 }, mv2 = { id: 'mv2', title: 'Suzanna Official Music Video', artist: 'Sauti Sol', duration: 236 };
  eq('no server could say: not remembered as "no video"', [await musicVideoFor('a', song, [async () => null]), knownVideo('a')], [null, undefined]);
  eq('the first server down: the second is asked', await musicVideoFor('b', song, [async () => null, async () => [mv]]), 'mv');
  eq('found: known at once from then on', knownVideo('b'), 'mv');
  const asked = []; await musicVideoFor('c', song, [async (q) => { asked.push(q); return asked.length === 1 ? [{ id: 'x', title: 'Something else', artist: 'Nobody', duration: 200 }] : [mv]; }]);
  eq('not among the first results: asked again in other words', [asked.length, knownVideo('c')], [2, 'mv']);
  await musicVideoFor('d', song, [async () => [mv, mv2]]);
  eq('YouTube will not play the first one here: the next is used', knownVideo('d', (id) => id === 'mv'), 'mv2');
  eq('no music video: the artist\'s own visualiser, never a remix or a cover', rankMusicVideos(song, [{ id: 'r', title: 'Sauti Sol - Suzanna Remix', artist: 'Sauti Sol', duration: 231 }, { id: 'v', title: 'Sauti Sol - Suzanna (Visualizer)', artist: 'Sauti Sol', duration: 231 }, { id: 'k', title: 'Suzanna cover', artist: 'Someone', duration: 231 }]).map((x) => x.id), ['v']);
}
eq('a "- Topic" upload is the cover picture, never the video', musicVideoScore(song, { id: 't', title: 'Suzanna', artist: 'Sauti Sol - Topic', duration: 231 }), 0);

console.log('\nParty Mode: what a guest may send');
const good = { t: 'add', guest: 'g1abc', name: 'Wanjiru', song: { dz: 3135556, title: 'Melanin', artist: 'Sauti Sol', artistId: 1, duration: 200, cover: 'https://cdn-images.dzcdn.net/images/cover/c4f0888eeaf101a016ab3d43a612a404/250x250-000000-80-0-0.jpg' } };
eq('a song from the catalogue is taken', validAdd(good)?.song.dz, 3135556);
eq('a cover from anywhere but Deezer\'s image servers is dropped, the song kept', validSong({ ...good.song, cover: 'https://evil.example/x.jpg' })?.cover, undefined);
eq('no id, no song', validAdd({ ...good, song: { ...good.song, dz: 'abc' } }), null);
eq('a title the length of a book is not a title', validSong({ ...good.song, title: 'x'.repeat(500) }), null);
eq('a guest id with odd characters is refused', validAdd({ ...good, guest: '<script>' }), null);
eq('a name: tags and control characters gone, 24 letters at most', cleanName('<b>Wanjiru</b>\u0007 the very long named guest'), 'bWanjiru/b the very long');
eq('no name: "A guest"', cleanName('   '), 'A guest');
eq('the host\'s message is checked too', validNow({ t: 'now', host: 'Adrian', playing: { title: 'A', artist: 'B', cover: 'javascript:alert(1)' }, next: [{ title: 'C', artist: 'D', by: 'Wanjiru' }, { bad: 1 }] }),
  { t: 'now', host: 'Adrian', playing: { title: 'A', artist: 'B', cover: undefined }, next: [{ title: 'C', artist: 'D', by: 'Wanjiru' }] });
eq('first song: yes', mayAdd(10_000, undefined, 0, false).ok, true);
eq('too soon after the last', mayAdd(10_000, 10_000 - ADD_GAP_MS + 1, 0, false).ok, false);
eq(`${MAX_WAITING} waiting already`, mayAdd(99_000, 0, MAX_WAITING, false).ok, false);
eq('already in the queue', mayAdd(99_000, 0, 0, true).ok, false);

console.log('\nMove from Spotify');
const pasted = `my faves https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc
https://open.spotify.com/intl-fr/album/4aawyAB9vmqN3uQ7FjRGTy and spotify:playlist:37i9dQZF1DXcBWIGoYBM5M again
https://open.spotify.com/track/3sK8wGT43QFpWrvNQsrQya (a song, not a list)`;
eq('every playlist and album link, once, in order; songs and repeats left out', parseSpotifyLinks(pasted), [{ kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' }, { kind: 'album', id: '4aawyAB9vmqN3uQ7FjRGTy' }]);
const page = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { name: 'Gym', trackList: [
  { title: 'Calm Down', subtitle: 'Rema, Selena Gomez', duration: 239318 }, { title: 'Sura Yako', subtitle: 'Sauti Sol', duration: 220000 }, { title: 5 } ] } } } } } })}</script></html>`;
eq('an embed page: its name and songs', parseEmbed(page), { name: 'Gym', songs: [{ title: 'Calm Down', artist: 'Rema, Selena Gomez', durationMs: 239318 }, { title: 'Sura Yako', artist: 'Sauti Sol', durationMs: 220000 }] });
eq('a page without the data: null', parseEmbed('<html>nothing</html>'), null);
const csv = '﻿"Track URI","Track Name","Artist Name(s)","Duration (ms)"\n"spotify:track:1","Love Nwantiti (Ah Ah Ah)","CKay;Joeboy;Kuami Eugene","145000"\n"spotify:track:2","Unavailable, ""quoted""","Bien","210000"\n';
eq('an Exportify CSV: quotes, commas and ; between artists', parseCsv(csv, 'Afro')?.songs, [{ title: 'Love Nwantiti (Ah Ah Ah)', artist: 'CKay, Joeboy, Kuami Eugene', durationMs: 145000 }, { title: 'Unavailable, "quoted"', artist: 'Bien', durationMs: 210000 }]);
eq('a CSV with plain columns and m:ss lengths', parseCsv('Title,Artist,Duration\nNairobi,Bensoul,3:41\n')?.songs, [{ title: 'Nairobi', artist: 'Bensoul', durationMs: 221000 }]);
eq('a CSV with no title or artist column: null', parseCsv('a,b\n1,2\n'), null);
eq('the lead artist', leadArtist('Burna Boy, Ed Sheeran'), 'Burna Boy');
eq('the search: lead artist, title without its featuring', searchFor({ title: 'Calm Down (with Selena Gomez)', artist: 'Rema, Selena Gomez', durationMs: 0 }), 'Rema Calm Down');
const hits = [
  { id: 1, title: 'Calm Down (Sped Up)', artist: 'Rema', artistId: 1, duration: 180 },
  { id: 2, title: 'Calm Down', artist: 'Rema', artistId: 1, duration: 239 },
  { id: 3, title: 'Calm Down', artist: 'Karaoke Kings', artistId: 9, duration: 239 },
];
eq('the same song by the same artist, not a sped-up edit or a karaoke copy', pickCatalogue({ title: 'Calm Down', artist: 'Rema, Selena Gomez', durationMs: 239318 }, hits)?.id, 2);
eq('a song that is not in the catalogue is not guessed', pickCatalogue({ title: 'Nyaboke', artist: 'Okello Max', durationMs: 200000 }, hits), null);

console.log('\nSoundtracks');
eq('"(Original Motion Picture Soundtrack)" names its film', soundtrackOf('Dune: Part Two (Original Motion Picture Soundtrack)'), 'dune part two');
eq('a series: "Soundtrack from the Netflix Series"', soundtrackOf('Stranger Things (Soundtrack from the Netflix Original Series)'), 'stranger things');
eq('title last: "Music From The Motion Picture Top Gun"', soundtrackOf('Music From The Motion Picture Top Gun'), 'top gun');
eq('"Wicked: The Soundtrack"', soundtrackOf('Wicked: The Soundtrack'), 'wicked');
eq('a bare "<Title> Soundtrack" upload does not count', soundtrackOf('Gladiator II Soundtrack'), null);
eq('a piano or "inspired" album is not the soundtrack', [soundtrackOf('Encanto (Piano Soundtrack Covers)'), soundtrackOf('Bridgerton (Soundtrack Inspired)')], [null, null]);
eq('"Music From And Inspired By" is the studio\'s own', soundtrackOf('Black Panther The Album Music From And Inspired By'), 'black panther');
const albums = [
  { id: 1, title: 'Dune: Part Two (Original Motion Picture Soundtrack)', type: 'album', artist: 'Hans Zimmer', date: '', artistId: 0 },
  { id: 2, title: 'Dune (Original Motion Picture Soundtrack)', type: 'album', artist: 'Hans Zimmer', date: '', artistId: 0 },
];
eq('"Dune" is not "Dune: Part Two"', pickSoundtrack('Dune', albums)?.id, 2);
eq('a remake: the soundtrack from its own year', byYear([{ id: 'a', year: 1994 }, { id: 'b', year: 2019 }], 2019)?.id, 'b');
eq('no year known: the first', byYear([{ id: 'a', year: 0 }, { id: 'b', year: 0 }], 2019)?.id, 'a');

console.log('\nYour month in Sauti');
const at = (d, h = 20) => new Date(2026, 10, d, h).getTime();
let log = [];
const play = (d, artist, title, secs, h, dur = 200) => { log = addPlay(log, { at: at(d, h), artist, title, secs, dur }, at(30)); };
play(1, 'Bien', 'Inauma', 200, 21); play(2, 'Bien', 'Inauma', 200, 22); play(3, 'Bien', 'Bad Vibes', 190, 20);
play(3, 'Sauti Sol', 'Suzanna', 12, 9); // a skip: its seconds count, the play does not
play(10, 'Nviiri', 'Pombe', 180, 23); play(11, 'Nviiri', 'Pombe', 180, 23); play(12, 'Bien', 'Inauma', 200, 19);
log = addPlay(log, { at: new Date(2026, 9, 20).getTime(), artist: 'Bien', title: 'Inauma', secs: 200, dur: 200 }, at(30));
const r = monthRecap(log, 2026, 10);
eq('minutes are every second listened', r.minutes, Math.round((200 * 3 + 190 + 12 + 180 * 2) / 60));
eq('plays: 30 seconds or more', r.plays, 6);
eq('top song and top artist', [r.topSongs[0].title, r.topSongs[0].plays, r.topArtists[0].artist], ['Inauma', 3, 'Bien']);
eq('new artists: heard first this month (Bien was heard in October)', r.newArtists, 1);
eq('days with music, and the longest run', [r.daysListened, r.longestStreak], [6, 3]);
eq('when they listen most', r.partOfDay, 'evenings');
eq('a month with nothing: null', monthRecap(log, 2026, 0), null);
eq('a play under 30 seconds, of a long song, does not count', counts({ secs: 20, dur: 200 }), false);
eq('a short song played half through counts', counts({ secs: 22, dur: 40 }), true);
eq('plays older than the log keeps fall away', addPlay([{ at: 0, artist: 'a', title: 'b', secs: 50, dur: 60 }], { at: KEEP_DAYS * 86_400_000 + 5, artist: 'c', title: 'd', secs: 50, dur: 60 }, KEEP_DAYS * 86_400_000 + 10).length, 1);
eq('first week of a month: the month just ended', recapMonthFor(new Date(2027, 0, 3)), { year: 2026, month: 11, ended: true });
eq('after that: this month so far', recapMonthFor(new Date(2026, 11, 20)), { year: 2026, month: 11, ended: false });
eq('the WhatsApp words', shareText(r, 'https://x.example/').split('\n')[0], 'My November in Sauti 🎧');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
