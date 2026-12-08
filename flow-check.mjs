// node --experimental-strip-types flow-check.mjs
// Flow Channels › For You (services/flowForYouCore.ts; owner, 2026-12-08).
import { readFileSync } from 'node:fs';
const { pickSeeds, rankForYou, turnDown, coldStart, emptyNotForMe, FY_SEEDS } = await import('./src/services/flowForYouCore.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };

const W = (id, title, ts, type = 'movie') => ({ mediaId: id, mediaType: type, timestamp: ts, item: { title } });
const M = (id, title, genre_ids = [18], vote_average = 7, vote_count = 1000) => ({ id, title, genre_ids, vote_average, vote_count, backdrop_path: '/b.jpg', poster_path: '/p.jpg', type: 'movie' });

console.log('\nwhat it recommends from');
const seeds = pickSeeds([W(1, 'Dune', 300), W(2, 'Arrival', 200), W(1, 'Dune', 100), W(3, 'Severance', 250, 'tv')], [{ id: 9, title: 'Heat', media_type: 'movie' }]);
eq('the latest watched first, each title once, then My List', seeds.map((s) => s.title), ['Dune', 'Severance', 'Arrival', 'Heat']);
eq('a series is recommended from as a series', seeds.find((s) => s.title === 'Severance').type, 'tv');
const binge = pickSeeds(Array.from({ length: 9 }, (_, i) => W(100 + i, `T${i}`, 1000 - i)), [{ id: 9, title: 'Heat' }, { id: 8, title: 'Ronin' }, { id: 7, title: 'Collateral' }]);
eq(`never more than ${FY_SEEDS}, and My List keeps two places`, [binge.length, binge.slice(-2).map((s) => s.title)], [FY_SEEDS, ['Heat', 'Ronin']]);
eq('a removed title is not a seed', pickSeeds([{ ...W(5, 'Gone', 10), removed: true }], []).length, 0);

console.log('\nthe channel');
const s2 = [{ id: 1, type: 'movie', title: 'Dune', at: 2 }, { id: 2, type: 'movie', title: 'Arrival', at: 1 }];
const recs = [
  [M(10, 'Interstellar', [878]), M(11, 'Blade Runner 2049', [878]), M(12, 'Dune Part Two', [878]), M(2, 'Arrival')],
  [M(11, 'Blade Runner 2049', [878]), M(13, 'Contact', [878, 18]), M(14, 'Romcom', [10749], 6.1, 50)],
];
const ch = rankForYou(s2, recs);
eq('found from two of their titles: first, and says both', [ch[0].item.title, ch[0].because], ['Blade Runner 2049', 'Because you watched Dune and Arrival']);
eq('every title says why it is there', ch.every((p) => /^Because you watched /.test(p.because)), true);
eq('never one of their own titles back', ch.some((p) => p.item.id === 2), false);
const noWatched = rankForYou(s2, recs, { exclude: new Set([10]) });
eq('nothing already watched or saved', noWatched.some((p) => p.item.id === 10), false);
eq('not the same reason twice running while there is a choice', ch.every((p, i) => !i || p.because !== ch[i - 1].because || ch.slice(i).every((q) => q.because === p.because)), true);
const noArt = rankForYou(s2, [[{ ...M(20, 'No picture'), backdrop_path: null, poster_path: null }, M(21, 'Has one')]]);
eq('a title with no picture is left out', noArt.map((p) => p.item.title), ['Has one']);

console.log('\nNot for me');
let nfm = turnDown(emptyNotForMe(), M(13, 'Contact', [878, 18]), 5);
eq('turned down: remembered, with its genres counted', [nfm.ids['13'], nfm.genres['878'], nfm.genres['18']], [5, 1, 1]);
eq('never shown again', rankForYou(s2, recs, { notForMe: nfm }).some((p) => p.item.id === 13), false);
nfm = turnDown(nfm, M(40, 'X', [10749]));
nfm = turnDown(nfm, M(41, 'Y', [10749]));
const romance = [[M(50, 'Love story', [10749], 8), M(51, 'Space story', [878], 7.6)]];
eq('a genre turned down twice comes round less', rankForYou([s2[0]], romance, { notForMe: nfm })[0].item.title, 'Space story');
eq('and a genre they love comes round more', rankForYou([s2[0]], [[M(60, 'Drama', [18], 7), M(61, 'Comedy', [35], 7.2)]], { liked: { 18: 1 } })[0].item.title, 'Drama');
let big = emptyNotForMe();
for (let i = 0; i < 320; i++) big = turnDown(big, M(1000 + i, 't'), i);
eq('only the last 300 turned down are kept', [Object.keys(big.ids).length, !!big.ids['1319'], !!big.ids['1000']], [300, true, false]);

console.log('\nno history yet');
const cold = coldStart([M(70, 'A'), M(71, 'B')], 'Thriller');
eq('their favourite genre, said plainly', cold[0].because, 'Because you like Thriller');
eq('or what is popular, saying it is learning', coldStart([M(70, 'A')], null)[0].because, 'Popular this week, while we learn your taste');

console.log('\nwired in');
const v = readFileSync('./src/components/FlowChannelsView.tsx', 'utf8');
eq('For You is the first channel and the one it opens on', /FOR_YOU = 'foryou'/.test(v) && /useState\(FOR_YOU\)/.test(v), true);
eq('each trailer is a decision: Watch now, My List, Not for me', /Watch now/.test(v) && /toggleMyList/.test(v) && /Not for me/.test(v), true);
eq('the reason shows over the trailer', /forYou && reason \? reason/.test(v), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
