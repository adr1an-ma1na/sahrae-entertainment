// Fixes from the five-tester QA pass of 2026-12-10, pinned so they stay fixed.
// node --experimental-strip-types qa-check.mjs --offline
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log(`  FAIL ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
};

// A tiny localStorage for the modules that use one.
const mem = new Map();
const store = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; }, clear: () => mem.clear(),
};
globalThis.localStorage = store;
globalThis.Storage = class { getItem(k) { return this.getItem(k); } };
Storage.prototype.getItem = function (k) { return store.getItem(k); };
Storage.prototype.setItem = function (k, v) { return store.setItem(k, v); };
Storage.prototype.removeItem = function (k) { return store.removeItem(k); };

console.log('one song is one song');
const { sameTrack, uniqueTracks } = await import('./src/services/sameTrack.ts');
const dz = { id: 'dz:866229942', title: 'Suzanna', artist: 'Sauti Sol', duration: 200, dz: { id: 866229942, artistId: 1 } };
const yt = { id: 'KNEd-OkExKY', title: 'Suzanna', artist: 'Sauti Sol', duration: 201, dz: { id: 866229942, artistId: 1 } };
const ytPlain = { id: 'KNEd-OkExKY', title: 'Suzanna (Official Video)', artist: 'Sauti Sol', duration: 201 };
eq('the catalogue song and its YouTube upload', sameTrack(dz, yt), true);
eq('the same title and artist, spelling aside', sameTrack(dz, ytPlain), true);
eq('another song by the artist is not it', sameTrack(dz, { ...ytPlain, id: 'x', title: 'Melanin' }), false);
eq('a liked list keeps one of each', uniqueTracks([dz, yt, ytPlain]).length, 1);
eq('episodes are never matched by name', sameTrack({ ...dz, isPodcast: true }, { ...ytPlain, isPodcast: true }), false);

console.log('\nspeed belongs to the kind of listening');
const { rateKind, rateFor, keepRate } = await import('./src/services/listenRate.ts');
eq('what each is', [rateKind({ id: 'abc' }), rateKind({ id: 'pod:x' }), rateKind({ id: 'v', isPodcast: true }), rateKind({ id: 'ab:b:3' }), rateKind({ id: 'x' }, 'Audiobook:b')], ['song', 'podcast', 'podcast', 'book', 'book']);
keepRate('podcast', 1.5); keepRate('song', 2);
eq('a fast podcast leaves songs at 1x', [rateFor('podcast'), rateFor('song'), rateFor('book')], [1.5, 1, 1]);
keepRate('book', 1.25);
eq('the book keeps its own', [rateFor('book'), rateFor('podcast')], [1.25, 1.5]);

console.log('\na shared device');
mem.clear();
const { claimDevice, forgetAccount, OWNER_KEY } = await import('./src/services/deviceOwner.ts');
store.setItem('sahrae.podcast.follows.v1', '["njeri-show"]');
store.setItem('sahrae_accounts', '{"a":1,"b":2}');
eq('the first account becomes the owner of what is here', [claimDevice('njeri'), store.getItem(OWNER_KEY), store.getItem('sahrae.podcast.follows.v1')], [false, 'njeri', '["njeri-show"]']);
eq('another account does not see it', [claimDevice('akinyi'), store.getItem('sahrae.podcast.follows.v1')], [true, null]);
store.setItem('sahrae.podcast.follows.v1', '["akinyi-show"]');
eq('and the first gets theirs back', [claimDevice('njeri'), store.getItem('sahrae.podcast.follows.v1')], [true, '["njeri-show"]']);
eq('the same account again: nothing moves', claimDevice('njeri'), false);
store.setItem('sahrae_my_list_akinyi_p1', '[1]');
forgetAccount('akinyi');
eq('deleting one account leaves the others and the sign-ins', [store.getItem('sahrae.podcast.follows.v1'), store.getItem('sahrae_accounts'), store.getItem('sahrae_my_list_akinyi_p1'), [...mem.keys()].some((k) => k.includes('stash.akinyi'))], ['["njeri-show"]', '{"a":1,"b":2}', null, false]);

console.log('\nlists emptied on purpose stay empty');
mem.clear();
const { adoptOrphans } = await import('./src/services/orphanLists.ts');
store.setItem('sahrae_my_list_u1_old', JSON.stringify([{ id: 1 }]));
eq('never saved: the old profile\'s list is taken in', adoptOrphans(store, 'sahrae_my_list_', 'u1', 'sahrae_my_list_u1_new').length, 1);
store.setItem('sahrae_my_list_u1_new', '[]');
eq('emptied: stays empty', adoptOrphans(store, 'sahrae_my_list_', 'u1', 'sahrae_my_list_u1_new').length, 0);

console.log('\nwired in');
const src = (f) => readFileSync(f, 'utf8');
const ml = src('./src/hooks/useMyList.ts');
eq('My List: every change reads the saved list and tells every screen', /const now = readList\(key\)/.test(ml) && /dispatchEvent\(new Event\(MY_LIST_EVENT\)\)/.test(ml), true);
const pm = src('./src/components/PlayerModal.tsx');
eq('browsing a season does not change the episode playing', /onClick=\{\(\) => setBrowseSeason\(s\.season_number\)\}/.test(pm), true);
eq('a series opened from a poster starts where it was left', /const fromSaved = currentMediaType === 'tv' && !initialSeason && !initialEpisode/.test(pm), true);
eq('no "Ad Shield protected you" on an ordinary click', /window\.addEventListener\('blur', handleBlur\)/.test(pm), false);
eq('Back closes a panel on the player bar, not the film', (pm.match(/role="dialog" data-tv-layer aria-label=|role="dialog" data-tv-layer/g) || []).length >= 4, true);
const mu = src('./src/hooks/useMusic.tsx');
eq('crossfade hands on through the current queue and leaves Repeat One alone', /repeatRef\.current === 'one'/.test(mu) && /skipRef\.current\(\);/.test(mu), true);
eq('crossfade is off unless chosen', /'sahrae\.music\.crossfade'\) \|\| '0'/.test(mu), true);
eq('watching one music video is not the listener\'s choice', /videoOnceRef\.current = v && !remember/.test(mu), true);
eq('episodes are episodes wherever they come from', /isPodcast: true/.test(src('./src/services/itunesPodcasts.ts')) && /isPodcast: true/.test(src('./src/services/podcastRss.ts')), true);
eq('the add-to-playlist sheet is fresh each time', /return addSheetTrack \? <Sheet \/> : null;/.test(src('./src/components/AddToPlaylistSheet.tsx')), true);
const nav = src('./src/tv/spatialNavigation.ts');
eq('a computer with a mouse never turns into the TV layout from a key', /if \(!onTelevision\(\) && mouseComputer\(\)\) return;/.test(nav), true);
eq('a new window takes the remote', /const first = layer\.querySelector<HTMLElement>\('\[data-tv-initial\]'\) \|\| nearestToViewportTopLeft\(inside\)/.test(nav), true);
eq('the match picture always holds the remote', /tabIndex=\{0\} data-tv-focusable data-tv-autofocus aria-label=\{canTap\(\)/.test(src('./src/components/SportsView.tsx')), true);
eq('the privacy card starts on Essential only', /choose\(false\)\} data-tv-focusable data-tv-autofocus/.test(src('./src/components/ConsentBanner.tsx')), true);
eq('no Android-only requests from the website', /if \(!Capacitor\.isNativePlatform\(\)\) return;/.test(src('./src/services/eq.ts')), true);

console.log('\nthe address follows the section');
const { tabFromHash, hashFor } = await import('./src/services/webHistory.ts');
eq('sections from the address', [tabFromHash('#/movies'), tabFromHash('#/'), tabFromHash(''), tabFromHash('#/nowhere'), tabFromHash('#legal-privacy')], ['movies', 'home', null, null, null]);
eq('and back', [hashFor('home'), hashFor('music')], ['#/', '#/music']);
const app = src('./src/App.tsx');
eq('the website pushes a section and an open film; Back closes the film first', /window\.history\.pushState\(st, '', url\)/.test(app) && /layer: 'player'/.test(app) && /if \(isPlayerOpen\(\)\) \{ closedByBack\.current = true; closePlayer\(\); \}/.test(app), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
