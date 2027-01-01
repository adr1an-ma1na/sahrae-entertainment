// node --experimental-strip-types sportsplan-check.mjs
// Live Sports: feeds in order of quality and of what works, small copies apart, and two feeds
// racing when the first is slow (owner, 2026-12-30).
import { readFileSync } from 'node:fs';
import { isLowData, describeFeed, orderFeeds, groupFeeds, nextFeed, rivalWins, whenOf, failedLately, GIVE_FIRST_MS } from './src/services/sportsPlan.ts';
let pass = 0, fail = 0;
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const S = (id, label, site, o = {}) => ({ id, eventId: 'e', source: site, url: `https://${site}/${id}`, embed: `https://${site}/${id}`, kind: 'server', type: 'hls', label, status: 'unverified', healthScore: 50, consecutiveFailures: 0, consecutiveSuccesses: 0, ...o });

console.log('\nwhat is a small copy');
eq('by label', ['4 · 540p backup', '2 · PPV · SD', '1 · Sky Sports F1 · HD', '1080p', 'SDR Sport'].map((label) => isLowData({ label })), [true, true, false, false, false]);
eq('by address', [isLowData({ url: 'https://s.st/embed/x_540p' }), isLowData({ url: 'https://s.st/embed/soccer/a-vs-b540p' }), isLowData({ url: 'https://s.st/embed/a-vs-b1080p' })], [true, true, false]);
eq('what it really sends beats what it says', [isLowData({ label: 'HD' }, 480), isLowData({ label: 'SD' }, 1080)], [true, false]);

console.log('\nas a viewer reads it');
eq('whose picture, how sharp, which language', describeFeed('2 · Sky Sports F1 · HD · Dutch', 2), { name: 'Sky Sports F1', quality: 'HD', language: 'Dutch' });
eq('a site that says nothing is numbered', [describeFeed('1 · PPV · HD', 1).name, describeFeed('3 · 1080p', 3), describeFeed('4 · 540p backup', 4).quality], ['Feed 1', { name: 'Feed 3', quality: '1080p', language: '' }, '540p']);
eq('measured size over the listed one', describeFeed('1 · ESPN · HD', 1, 720).quality, '720p');

console.log('\nin order');
const now = 1e9, site = (f) => f.url.split('/')[2];
const F = [{ url: 'https://a/1', label: 'HD' }, { url: 'https://a/1_540p', label: 'SD' }, { url: 'https://b/2', label: '1080p' }, { url: 'https://c/3', label: 'HD' }];
eq('small copies last, even of the best site', orderFeeds(F, site, {}, now).map((f) => f.url), ['https://a/1', 'https://b/2', 'https://c/3', 'https://a/1_540p']);
eq('a site that just failed here goes behind', orderFeeds(F, site, { a: { bad: now - 6e4 } }, now)[0].url, 'https://b/2');
eq('forgotten after 20 minutes, or once it plays', [failedLately({ bad: now - 21 * 6e4 }, now), failedLately({ bad: now - 6e4, ok: now }, now)], [false, false]);

console.log('\nwhat is offered');
const L = [S('hd', 'HD', 'a'), S('dead', '1080p', 'b', { status: 'offline' }), S('sd', '540p', 'a')];
const g = groupFeeds(L, 'hd');
eq('full, small and down apart', [g.main, g.low, g.down].map((x) => x.map((s) => s.id)), [['hd'], ['sd'], ['dead']]);
eq('the one playing is never put away', groupFeeds(L, 'dead').main.map((s) => s.id), ['hd', 'dead']);

console.log('\nthe next one');
const M = [S('a1', 'HD', 'a'), S('a2', 'SD', 'a'), S('b1', '1080p', 'b'), S('b2', '540p', 'b')];
eq('another full picture first', nextFeed(M, 'a1', new Set(['a1']), now).id, 'b1');
eq('a small copy once the full ones have failed', nextFeed(M, 'b1', new Set(['a1', 'b1']), now).id, 'a2');
eq('nothing else: nothing', nextFeed([M[0]], 'a1', new Set(['a1']), now), null);

console.log('\nthe race');
eq('the first keeps its place while it has time, or once it plays', [rivalWins(3000, false, true, false), rivalWins(9000, true, true, false)], [false, false]);
eq('a ready one takes over after that', rivalWins(GIVE_FIRST_MS, false, true, false), true);
eq('one still loading does not', rivalWins(20000, false, false, false), false);
eq('a small copy waits a little longer', [rivalWins(GIVE_FIRST_MS, false, true, true), rivalWins(GIVE_FIRST_MS + 2000, false, true, true)], [false, true]);

console.log('\nby when');
const noon = new Date(2026, 11, 30, 12).getTime(), H = 3600e3;
eq('live, soon, today, tomorrow, later', [whenOf(noon - H, true, noon), whenOf(noon + 2 * H, false, noon), whenOf(noon + 8 * H, false, noon), whenOf(noon + 20 * H, false, noon), whenOf(noon + 60 * H, false, noon)], ['live', 'soon', 'today', 'tomorrow', 'later']);

console.log('\nthe screen');
const view = readFileSync('src/components/SportsView.tsx', 'utf8').replace(/\r\n/g, '\n'), helper = readFileSync('public/frame-options.js', 'utf8');
eq('a waiting feed says when its picture is in', helper.includes("up({ sahrae: 'warm-ready' })") && /d\.sahrae === 'warm-ready'\) \{/.test(helper), true);
eq('nothing loads by itself on mobile data', view.includes("isTelevision() || line === 'wifi' || line === 'ethernet'"), true);
eq('out of sight it cannot be reached or counted', view.includes("'aria-hidden': true, inert: true") && view.includes('if (!pre) noteSportsWatch(m);'), true);
eq('a refresh does not blank the list', view.includes('if (!readStaleCache()) setLoading(true);'), true);
eq('a feed out of sight is asked to play', /iframe\[name="sahrae-warm"\]'\) \|\| \[\]\) if \(!readyRef[^\n]+tellFrame\(f, 'play'\)/.test(view), true);
eq('an event the source still lists as on is kept', view.includes("if (m.live && m.id.startsWith('ppv-')) return true;"), true);
const live = readFileSync('src/components/LiveTVView.tsx', 'utf8');
eq('the TV app never asks for the full screen that doubles every size', [view.split('!fillsInPage() && (el?.requestFullscreen').length - 1, live.split('requestFullscreen && !fillsInPage()').length - 1], [2, 2]);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
