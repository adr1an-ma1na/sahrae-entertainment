// node --experimental-strip-types faceoff-check.mjs
// Face-off (services/faceoff.ts; owner, 2026-11-29): four that fit, two at a time, three
// choices to a pick the viewer made.
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { pickContenders, nextPair, champion, roundsFor, notePassedOver, readSeen, REST_DAYS } = await import('./src/services/faceoff.ts');

let pass = 0, fail = 0;
const eq = (name, a, b) => {
  if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); }
  else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); }
};
const m = (id, vote, genre, pic = true) => ({ id, title: 'T' + id, overview: '', poster_path: null, backdrop_path: pic ? '/b.jpg' : null, vote_average: vote, genre_ids: [genre] });
const ids = (list) => list.map((x) => x.id);

console.log('\nthe four');
const pool = [m(1, 8.5, 18), m(2, 8.4, 18), m(3, 8.2, 35), m(4, 8.0, 28), m(5, 7.9, 28), m(6, 7.6, 99), m(7, 9.0, 18, false), m(8, 5.9, 12)];
eq('best rated, one per first genre while there is a choice', ids(pickContenders(pool)), [1, 3, 4, 6]);
eq('no picture or a weak rating: not offered', pickContenders(pool).some((x) => x.id === 7 || x.id === 8), false);
eq('few genres: filled with the best of the rest', ids(pickContenders([m(1, 8, 18), m(2, 7.9, 18), m(3, 7.8, 18), m(4, 7.7, 18)])), [1, 2, 3, 4]);
const now = 10 * 86_400_000;
eq('passed over lately: rests', ids(pickContenders(pool, { 1: now - 86_400_000 }, now)), [2, 3, 4, 6]);
eq(`back after ${REST_DAYS} days`, ids(pickContenders(pool, { 1: now - REST_DAYS * 86_400_000 - 1 }, now))[0], 1);

console.log('\nthree choices to a pick');
const four = ids(pickContenders(pool)).map((id) => pool.find((x) => x.id === id));
eq('1 v 2 first', ids(nextPair(four, [])), [1, 3]);
eq('then 3 v 4', ids(nextPair(four, [four[1]])), [4, 6]);
eq('then the two winners', ids(nextPair(four, [four[1], four[3]])), [3, 6]);
eq('then it is decided, and the pick is the last choice', [nextPair(four, [four[1], four[3], four[3]]), champion(four, [four[1], four[3], four[3]])?.id], [null, 6]);
eq('three choices in all', roundsFor(four), 3);
const three = four.slice(0, 3);
eq('with three: 1 v 2, then the winner against the third', [ids(nextPair(three, [])), ids(nextPair(three, [three[0]])), champion(three, [three[0], three[2]])?.id, roundsFor(three)], [[1, 3], [1, 4], 4, 2]);
eq('with two: one choice', [ids(nextPair(four.slice(0, 2), [])), champion(four.slice(0, 2), [four[0]])?.id, roundsFor(four.slice(0, 2))], [[1, 3], 1, 1]);
eq('with one: nothing to choose, no pick to make', [nextPair([four[0]], []), roundsFor([four[0]])], [null, 0]);

console.log('\nremembered on this device');
notePassedOver([1, 3], 5000);
eq('the ones passed over rest', Object.keys(readSeen()).sort(), ['1', '3']);

console.log('\nwired in');
const qp = readFileSync('src/components/QuickPick.tsx', 'utf8');
const fo = readFileSync('src/components/FaceOff.tsx', 'utf8');
eq('offered from "What fits right now?", from the titles that fit the time and mood', qp.includes("{t(\"Can't decide? Face-off\")}") && qp.includes('<FaceOff pool={items}'), true);
eq('the pick says what it won against', fo.includes('You chose') && fo.includes('Over {losers.map(name)'), true);
eq('a remote can play it: the first card and Play take the focus', fo.includes("'data-tv-autofocus': true") && fo.includes('data-tv-focusable data-tv-autofocus className="lux-btn'), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
