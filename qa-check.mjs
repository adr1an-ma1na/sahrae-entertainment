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

console.log('\nthe second QA batch (2026-12-11)');
const { comingOn } = await import('./src/services/tmdb.ts');
const NOW = new Date(2026, 11, 11);
eq('a film out next week is coming, with its date', comingOn({ release_date: '2026-12-18' }, NOW), '18 Dec 2026');
eq('out today or before is not', [comingOn({ release_date: '2026-12-11' }, NOW), comingOn({ first_air_date: '2013-09-12' }, NOW), comingOn({}, NOW)], [null, null, null]);
const music = src('./src/hooks/useMusic.tsx');
eq('listening time is the time heard, not the furthest point', /l\.heard \+= step/.test(music) && /recordListen\(loadTaste\(\), before\.t\.artist, heard,/.test(music), true);
eq('the queue is kept and put back paused', /QUEUE_KEY = 'sahrae\.music\.queue\.v1'/.test(music) && /restoredRef\.current = q\[i\]\.id;\s*loadedIdRef\.current = q\[i\]\.id;/.test(music), true);
eq('a podcast or book starts where it was, through the load', /applyLocal\(local, c, takeStartAt\(c\.id\)\)/.test(music) && !/setTimeout\(\(\) => \{ try \{ seek\(p\.positionMs/.test(src('./src/components/PodcastsHome.tsx')), true);
eq('two playlists never share a name', /const freeName = /.test(music), true);
eq('a DJ switch is not a skip', /listenRef\.current\.neutral = true/.test(music), true);
const pmQa = src('./src/components/PlayerModal.tsx');
eq('Previous never goes into Specials (season 0)', /return selectedSeason > 1 && /.test(pmQa), true);
eq('series have Previous and Next on the bar', /aria-label="Previous episode"/.test(pm) && /aria-label="Next episode"/.test(pmQa), true);
eq('an unreleased title never plays', /if \(isPlaying && comingOn\(details\)\) setIsPlaying\(false\)/.test(pmQa), true);
const fb = src('./src/firebase.ts');
eq('a new password needs the current one', /export async function updatePassword\(user: User, newPassword: string, currentPassword: string\)/.test(fb), true);
eq('downloads can be cancelled, and show progress on the web', /cancel\(id: string\): void/.test(src('./src/services/downloads.ts')) && /got \/ total/.test(src('./src/services/downloads.ts')), true);
eq('windows keep keyboard focus', ['ProfileModal', 'LegalCenter', 'RemotePanel', 'EqualizerPanel', 'AddToPlaylistSheet', 'Onboarding', 'PlayerModal'].every((f) => /useFocusTrap/.test(src(`./src/components/${f}.tsx`))), true);
const radio = src('./src/components/AudioHubView.tsx');
eq('radio frequencies checked (Radio Maisha 102.7, Hot 96 96.0)', /name: 'Radio Maisha'[^}]*frequency: '102\.7'/.test(radio) && /name: 'Hot 96'[^}]*frequency: '96\.0'/.test(radio), true);
eq('Next with one station does not switch it off', /next\.url === stage\.url && onAir/.test(radio), true);
eq('TV text is at least about 18 px', /html\.tv-mode \.text-xs,/.test(src('./src/index.css')), true);
eq('holding OK on a channel favourites it', /data-tv-hold-action/.test(src('./src/components/LiveTVView.tsx')) && /\[data-tv-hold\]/.test(src('./src/tv/spatialNavigation.ts')), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
