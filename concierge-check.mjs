// node --experimental-strip-types concierge-check.mjs
// The Concierge as a consultation (services/conciergeCore.ts; owner, 2026-12-08:
// "not premium in decision making ... better probing could be done").
import { readFileSync } from 'node:fs';
const { consultQuery, widerQuery, rankConsult, moodsFor, settle, summary, STEPS, QUESTIONS, COMPANY, APPETITE } = await import('./src/services/conciergeCore.ts');
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const NOW = new Date(Date.UTC(2026, 11, 8, 18));

console.log('\nit asks before it answers');
eq('four questions, in a host\'s order', STEPS, ['company', 'time', 'mood', 'appetite']);
eq('each one a question', STEPS.every((s) => QUESTIONS[s].endsWith('?')), true);
eq('four kinds of company, four appetites', [COMPANY.length, APPETITE.length], [4, 4]);
eq('no horror or romance offered for the children', moodsFor('family').map((m) => m.id).some((id) => id === 'scary' || id === 'romantic'), false);
eq('no children\'s films offered for a date', moodsFor('date').some((m) => m.id === 'family'), false);
eq('a remembered "scary" with the family falls back to a mood that suits', settle({ company: 'family', time: 95, mood: 'scary', appetite: 'gem' }).mood !== 'scary', true);
eq('nonsense remembered is made sense of', settle({ company: 'aliens', time: 7, mood: 'x', appetite: 'y' }), { company: 'solo', time: 95, mood: 'light', appetite: 'crowd' });

console.log('\nevery answer changes the search');
const fam = consultQuery({ company: 'family', time: 95, mood: 'light', appetite: 'crowd' }, NOW);
const famTv = consultQuery({ company: 'family', time: 30, mood: 'light', appetite: 'crowd' }, NOW);
eq('the family, half an hour: series made for families (not Archer)', famTv.type === 'tv' && /10751/.test(famTv.params.with_genres) && /80/.test(famTv.params.without_genres), true);
eq('the family: films certified G or PG in the US system (never unrated: NR counts as under PG)', [fam.type, fam.params.certification_country, fam.params.certification, fam.params['certification.lte']], ['movie', 'US', 'G|PG', undefined]);
eq('and no horror, thrillers or crime', fam.params.without_genres, '27,53,80');
const date = consultQuery({ company: 'date', time: 130, mood: 'romantic', appetite: 'crowd' }, NOW);
eq('a date leaves out animation and children\'s films', date.params.without_genres, '16,10751');
const gem = consultQuery({ company: 'solo', time: 95, mood: 'thrilling', appetite: 'gem' }, NOW);
eq('a hidden gem: rated highly, by few', [gem.params['vote_average.gte'], gem.params['vote_count.lte'], gem.params.sort_by], ['7.2', '2500', 'vote_average.desc']);
const best = consultQuery({ company: 'solo', time: 95, mood: 'thrilling', appetite: 'acclaimed' }, NOW);
eq('the very best: rated highest by many', [best.params['vote_average.gte'], best.params['vote_count.gte']], ['7.6', '1500']);
const fresh = consultQuery({ company: 'friends', time: 30, mood: 'light', appetite: 'fresh' }, NOW);
eq('something new: series from the last eighteen months (30 minutes means episodes)', [fresh.type, fresh.params['first_air_date.gte']], ['tv', '2025-06-16']);
eq('the time still decides the length', [fresh.params['with_runtime.lte'], gem.params['with_runtime.lte']], ['30', '95']);
eq('too narrow widens to any standing, same company and length', [widerQuery({ company: 'family', time: 95, mood: 'light', appetite: 'gem' }, NOW).params.certification, widerQuery({ company: 'family', time: 95, mood: 'light', appetite: 'gem' }, NOW).params['vote_count.gte']], ['G|PG', '150']);

console.log('\none pick, with reasons');
const M = (id, title, vote_average, vote_count, genre_ids, year, backdrop = '/b.jpg') => ({ id, title, vote_average, vote_count, genre_ids, release_date: `${year}-03-01`, backdrop_path: backdrop, poster_path: '/p.jpg', overview: '', media_type: 'movie' });
const items = [
  M(1, 'Big Popular', 7.0, 30000, [28], 2019),
  M(2, 'Quiet Masterpiece', 8.1, 900, [53], 2021),
  M(3, 'No Picture', 8.4, 700, [53], 2020, null),
  M(4, 'Fine Thriller', 7.4, 1800, [53, 80], 2024),
];
const g = rankConsult(items, { company: 'solo', time: 95, mood: 'thrilling', appetite: 'gem' }, {}, NOW);
eq('a hidden gem puts the highly rated, little seen first', g[0].item.title, 'Quiet Masterpiece');
eq('a title with no picture cannot lead', g[0].item.backdrop_path !== null, true);
eq('the reasons say why, in words', g[0].reasons, ['Fits your 1½ hours', 'Thrilling, as you asked', 'Rated 8.1, yet only 900 have rated it']);
const crowd = rankConsult(items, { company: 'friends', time: 95, mood: 'thrilling', appetite: 'crowd' }, {}, NOW);
eq('a crowd favourite leans on how many loved it', crowd[0].item.title !== 'No Picture', true);
eq('friends round: says it plays well with a crowd', crowd.find((r) => r.item.id === 1).reasons.includes('Plays well with a crowd'), true);
eq('votes in thousands read as such', crowd.find((r) => r.item.id === 1).reasons.some((r) => /30k viewers/.test(r)), true);
const famR = rankConsult(items, { company: 'family', time: 95, mood: 'light', appetite: 'crowd' }, {}, NOW);
eq('for the family, it says the rating is fine for children', famR[0].reasons.some((r) => /Rated G or PG/.test(r)), true);
const passed = rankConsult(items, { company: 'solo', time: 95, mood: 'thrilling', appetite: 'gem' }, { 2: NOW.getTime() }, NOW);
eq('a title passed over in a face-off lately goes to the back', passed[passed.length - 1].item.id === 2 || passed[0].item.id !== 2, true);
const nw = rankConsult(items, { company: 'solo', time: 95, mood: 'thrilling', appetite: 'fresh' }, {}, NOW);
eq('something new says when it is from', nw.find((r) => r.item.id === 4).reasons.includes('New, from 2024'), true);
eq('the answers read back in a line', summary({ company: 'solo', time: 95, mood: 'thrilling', appetite: 'gem' }), ['Just me', '1½ hours', 'Thrilling', 'A hidden gem']);

console.log('\nwired in');
const qp = readFileSync('./src/components/QuickPick.tsx', 'utf8');
eq('the Concierge asks one question at a time and remembers the answers', /QUESTIONS\[step\]/.test(qp) && /sahrae\.concierge\.v2/.test(qp), true);
eq('it answers with one pick and its reasons, and another on request', /pick\.reasons/.test(qp) && /Another pick/.test(qp), true);
eq('the face-off is still there for the undecided', /FaceOff/.test(qp), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
