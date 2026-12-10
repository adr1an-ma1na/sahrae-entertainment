/**
 * The library: what the account sync carries (services/syncKeys.ts), how two
 * devices' lists merge, and where a title resumes (services/resume.ts).
 *
 * Run: node --experimental-strip-types library-check.mjs
 */
import { syncedKey, mergeScoped, isScopedKey, mergeBundles, unionById, noteChange, mergeLedgers, ITEM_LEDGER } from './src/services/syncKeys.ts';
import { readFileSync } from 'node:fs';
import { resumePoint, timeLeft, withStartAt } from './src/services/resume.ts';

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log(`  FAIL ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
};

console.log('\nwhat the account sync carries');
const U = 'b7c1e9a0-uid';
eq('Continue watching for this account and profile', syncedKey(`sahrae_watch_progress_${U}_profile_1`, U), true);
eq('My List for this account and profile', syncedKey(`sahrae_my_list_${U}_profile_1`, U), true);
eq('...and for the account with no profile', syncedKey(`sahrae_my_list_${U}`, U), true);
eq('another account\'s list on the same device is not sent', syncedKey('sahrae_my_list_someone-else_profile_1', U), false);
eq('a look-alike uid is not this account', syncedKey(`sahrae_my_list_${U}x_profile_1`, U), false);
eq('signed out, no per-account list goes anywhere', syncedKey(`sahrae_watch_progress_${U}_profile_1`, null), false);
eq('the fixed keys still travel (liked songs)', syncedKey('sahrae.music.liked.v1', U), true);
eq('caches do not', syncedKey('sahrae_tmdb_details_123', U), false);
eq('which keys merge rather than replace', [isScopedKey(`sahrae_my_list_${U}`), isScopedKey('sahrae.music.liked.v1')], [true, false]);

console.log('\ntwo devices\' lists merge');
const PK = `sahrae_watch_progress_${U}_p`;
const phone = [{ mediaId: 1, timestamp: 100, episode: 2 }, { mediaId: 2, timestamp: 90 }];
const tv = [{ mediaId: 3, timestamp: 120 }, { mediaId: 1, timestamp: 80, episode: 1 }];
const merged = mergeScoped(PK, phone, tv);
eq('every title either side has is kept', merged.map((x) => x.mediaId), [3, 1, 2]);
eq('the same title keeps its more recent entry', merged.find((x) => x.mediaId === 1).episode, 2);
eq('a device with an empty list loses nothing', mergeScoped(PK, [], tv).length, 2);
eq('an empty list from the server wipes nothing', mergeScoped(PK, phone, []).length, 2);
eq('nothing from the server, the device copy stands', mergeScoped(PK, phone, undefined), phone);
eq('nothing on the device, the server copy is taken', mergeScoped(PK, null, tv), tv);
eq('Continue watching keeps at most 30', mergeScoped(PK, Array.from({ length: 25 }, (_, i) => ({ mediaId: i, timestamp: i })), Array.from({ length: 25 }, (_, i) => ({ mediaId: 100 + i, timestamp: 100 + i }))).length, 30);
const LK = `sahrae_my_list_${U}_p`;
eq('My List keeps this device\'s order, then the other\'s additions', mergeScoped(LK, [{ id: 5 }, { id: 6 }], [{ id: 7 }, { id: 5 }]).map((x) => x.id), [5, 6, 7]);

console.log('\nwhere a title resumes');
eq('a film left at 41 minutes', resumePoint({ mediaType: 'movie', position: 2460, duration: 7200, server: 'vidlink' }), { server: 'vidlink', at: 2460 });
eq('the same episode resumes', resumePoint({ mediaType: 'tv', season: 2, episode: 5, position: 900, duration: 2700 }, 2, 5).at, 900);
eq('another episode starts at the beginning (on the same server)', resumePoint({ mediaType: 'tv', season: 2, episode: 5, position: 900, duration: 2700, server: 'vidzee' }, 2, 6), { server: 'vidzee', at: 0 });
eq('the first half-minute is not worth resuming', resumePoint({ mediaType: 'movie', position: 20, duration: 7200 }).at, 0);
eq('nor the closing credits', resumePoint({ mediaType: 'movie', position: 7150, duration: 7200 }).at, 0);
eq('no position known, start at the beginning', resumePoint({ mediaType: 'movie', server: 'vidrock' }), { server: 'vidrock', at: 0 });
eq('nothing saved', resumePoint(undefined), { at: 0 });
eq('time left', [timeLeft(2460, 7200), timeLeft(600, 1500), timeLeft(0, 100), timeLeft(100, 0)], ['1h 19m left', '15 min left', null, null]);

console.log('\nopening at the minute');
eq('VidLink gets startAt after its own query', withStartAt('https://vidlink.pro/movie/1?primaryColor=f59e0b', 'vidlink', 2460.7), 'https://vidlink.pro/movie/1?primaryColor=f59e0b&startAt=2460');
eq('VidFast too', withStartAt('https://vidfast.vc/movie/1?autoPlay=true', 'vidfast', 90), 'https://vidfast.vc/movie/1?autoPlay=true&startAt=90');
eq('VixSrc too', withStartAt('https://vixsrc.to/tv/1/1/2?lang=en', 'vixsrc', 331.2), 'https://vixsrc.to/tv/1/1/2?lang=en&startAt=331');
eq('a server that does not take one is left alone', withStartAt('https://www.2embed.cc/embedtv/1396&s=1&e=1', '2embed', 90), 'https://www.2embed.cc/embedtv/1396&s=1&e=1');
eq('no time, no parameter', withStartAt('https://vidlink.pro/movie/1?x=1', 'vidlink', 0), 'https://vidlink.pro/movie/1?x=1');

console.log('\nkey by key across devices (owner, 2026-12-05: playlists imported on the website, none on the TV)');
const PL = 'sahrae.music.playlists.v1', LIKED = 'sahrae.music.liked.v1', THEME = 'sahrae.theme.v1';
const spotify = [{ id: 'pl_1', name: 'Imported from Spotify', createdAt: 1, tracks: [{ id: 'a' }, { id: 'b' }] }];
// What the TV sent under the old sync: its whole library, no playlists, no key times.
const tvOld = { data: { [THEME]: 'midnight', 'sahrae.music.recent.v1': [{ id: 'z' }] }, stamps: { [THEME]: 900, 'sahrae.music.recent.v1': 900 } };
const web = { data: { [PL]: spotify, [THEME]: 'sand' }, stamps: {} };
const w = mergeBundles(web, tvOld);
eq('the website keeps its playlists when the account has none', w.data[PL], spotify);
eq('and sends them up', w.toRemote, true);
eq('it takes what it did not have', w.toLocal.includes('sahrae.music.recent.v1'), true);
const tvIn = mergeBundles({ data: { [THEME]: 'midnight' }, stamps: { [THEME]: 1000 } }, { data: w.data, stamps: w.stamps });
eq('the TV, signing in, gets the playlists', [tvIn.data[PL], tvIn.toLocal.includes(PL)], [spotify, true]);
eq('a device that never had playlists never removes them by saving something else', mergeBundles({ data: { [THEME]: 'x' }, stamps: { [THEME]: 5000 } }, { data: { [PL]: spotify, [THEME]: 'y' }, stamps: { [PL]: 10, [THEME]: 10 } }).data[PL], spotify);
eq('the later change of a key wins, either way round', [
  mergeBundles({ data: { [THEME]: 'new' }, stamps: { [THEME]: 20 } }, { data: { [THEME]: 'old' }, stamps: { [THEME]: 10 } }).data[THEME],
  mergeBundles({ data: { [THEME]: 'old' }, stamps: { [THEME]: 10 } }, { data: { [THEME]: 'new' }, stamps: { [THEME]: 20 } }).data[THEME],
], ['new', 'new']);
const fewer = [{ id: 'pl_1', name: 'Imported from Spotify', createdAt: 1, tracks: [{ id: 'a' }] }];
const removedB = noteChange({}, PL, spotify, fewer, 30);
eq('a deliberate removal (noted) is kept, not undone', mergeBundles({ data: { [PL]: fewer, [ITEM_LEDGER]: removedB }, stamps: { [PL]: 30, [ITEM_LEDGER]: 30 } }, { data: { [PL]: spotify }, stamps: { [PL]: 20 } }, 1000).data[PL], fewer);
eq('from before key times, two copies of a list are put together (the newer gives the order)', mergeBundles({ data: { [LIKED]: [{ id: 'a' }] }, stamps: {} }, { data: { [LIKED]: [{ id: 'b' }] }, stamps: { [LIKED]: 5 } }).data[LIKED], [{ id: 'b' }, { id: 'a' }]);

console.log('\nitem by item (owner, 2026-12-10: playlists imported on the laptop, missing in the APK, same account)');
const phonePl = [{ id: 'pl_phone', name: 'Gym', createdAt: 2, tracks: [{ id: 'g' }] }];
// The phone changed its own playlists AFTER the laptop imported: under the old rule its whole list won.
const later = mergeBundles({ data: { [PL]: phonePl }, stamps: { [PL]: 500 } }, { data: { [PL]: spotify }, stamps: { [PL]: 100 } });
eq('a device that changed its playlists later keeps the other device\'s imported ones too', later.data[PL].map((x) => x.id), ['pl_phone', 'pl_1']);
eq('and takes them, and sends the whole set to the account', [later.toLocal.includes(PL), later.toRemote], [true, true]);
const earlier = mergeBundles({ data: { [PL]: spotify }, stamps: { [PL]: 100 } }, { data: { [PL]: phonePl }, stamps: { [PL]: 500 } });
eq('the laptop, merging the phone\'s later copy, keeps its imports as well', earlier.data[PL].map((x) => x.id).sort(), ['pl_1', 'pl_phone']);
eq('a playlist only the account has reaches a device that has none', mergeBundles({ data: {}, stamps: {} }, { data: { [PL]: spotify }, stamps: { [PL]: 100 } }).data[PL], spotify);
const delLedger = noteChange({}, PL, [...spotify, ...phonePl], phonePl, 600);
eq('a playlist deleted on one device goes from the others', mergeBundles({ data: { [PL]: phonePl, [ITEM_LEDGER]: delLedger }, stamps: { [PL]: 600 } }, { data: { [PL]: [...spotify, ...phonePl] }, stamps: { [PL]: 100 } }, 1000).data[PL].map((x) => x.id), ['pl_phone']);
eq('a deleted playlist is noted once, not once per song', Object.keys(delLedger[PL + '#tracks'] || {}).length, 0);
const back = noteChange(delLedger, PL, phonePl, [...spotify, ...phonePl], 700);
eq('added back after a removal, it stays', mergeBundles({ data: { [PL]: [...spotify, ...phonePl], [ITEM_LEDGER]: back }, stamps: { [PL]: 700 } }, { data: { [PL]: phonePl, [ITEM_LEDGER]: delLedger }, stamps: { [PL]: 600 } }, 1000).data[PL].map((x) => x.id), ['pl_1', 'pl_phone']);
eq('two ledgers keep the latest removal and re-add', mergeLedgers({ [PL]: { x: { d: 5 } } }, { [PL]: { x: { d: 9, a: 7 } } }, 10), { [PL]: { x: { a: 7, d: 9 } } });
eq('removals older than a year are dropped', mergeLedgers({ [PL]: { x: { d: 1 } } }, {}, 400 * 86_400_000), { [PL]: {} });
eq('a song unliked on one device stays unliked', mergeBundles({ data: { [LIKED]: [{ id: 'a' }], [ITEM_LEDGER]: noteChange({}, LIKED, [{ id: 'a' }, { id: 'b' }], [{ id: 'a' }], 50) }, stamps: { [LIKED]: 50 } }, { data: { [LIKED]: [{ id: 'a' }, { id: 'b' }] }, stamps: { [LIKED]: 40 } }, 1000).data[LIKED], [{ id: 'a' }]);
eq('the ledger itself travels with the library', mergeBundles({ data: { [ITEM_LEDGER]: delLedger }, stamps: {} }, { data: {}, stamps: {} }).toRemote, true);
eq('the same playlist on two devices: songs from both, once each', unionById([{ id: 'p', tracks: [{ id: 'a' }] }], [{ id: 'p', tracks: [{ id: 'a' }, { id: 'c' }] }]), [{ id: 'p', tracks: [{ id: 'a' }, { id: 'c' }] }]);
eq('nothing to send when the account already has it all', mergeBundles({ data: { [THEME]: 'x' }, stamps: { [THEME]: 7 } }, { data: { [THEME]: 'x' }, stamps: { [THEME]: 7 } }).toRemote, false);
const leg = mergeBundles({ data: { [PL]: spotify }, stamps: {} }, { data: {}, stamps: {} }, 777);
eq('a list saved before key times gets one at its first merge, so later removals count', leg.stamps[PL], 777);
const cs = readFileSync('./src/services/cloudSync.ts', 'utf8');
eq('sending always merges with the account first, and sends nothing when it cannot', /let r: .*= null;\s*try \{ r = await reconcile\(uid\);/.test(cs) && /if \(!r\) return false;/.test(cs), true);
eq('every synced change is stamped with its time', /stampKey\(k\);/.test(cs), true);
eq('an open app checks again on return and every few minutes', /else void pull\(\)/.test(cs) && /setInterval\(\(\) => \{ if \(!document\.hidden\) void pull\(\); \}, RECHECK_MS\)/.test(cs), true);
eq('a change to a playlist or liked songs notes what it removed', /if \(listed\) noteRemovals\(k, before, v, nativeSetItem\);/.test(cs), true);
eq('a failed exchange with the account is shown, not silent', /failed\(error\);/.test(cs) && /export async function syncNow/.test(cs), true);
const sv = readFileSync('./src/components/SettingsView.tsx', 'utf8');
eq('Settings shows the sync state and a Sync now button', /<LibrarySync \/>/.test(sv) && /syncNow\(\)/.test(sv), true);
const um = readFileSync('./src/hooks/useMusic.tsx', 'utf8');
eq('Sauti reads playlists and likes again when a sync changes them', /addEventListener\(LIBRARY_SYNCED/.test(um) && /keys\.includes\(PL_KEY\)/.test(um), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
