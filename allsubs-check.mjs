// node --experimental-strip-types allsubs-check.mjs
// Owner, 2026-12-09: a server's own menu had subtitles while Sahrae's said none, "each
// server across board, not some". The real frame helper, run against pretend players
// that keep their subtitle lists in different places; and Sahrae's own list.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pickSubs, subsUrl, subLabel } from './src/services/openSubs.ts';
import { NO_CC } from './src/services/ytCaptions.ts';

let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const code = readFileSync('./public/frame-options.js', 'utf8');
const flush = () => new Promise((r) => setTimeout(r, 0));

/** A page with one film, `jw` optional, `scripts` inline, and network answers by address. */
function page({ jw = null, scripts = [], answers = {} } = {}) {
  const sent = [], listeners = {}, timers = [], intervals = [];
  const tracks = [];
  tracks.item = undefined;
  const video = {
    tagName: 'VIDEO', paused: false, ended: false, readyState: 4, currentTime: 30, duration: 2600, videoHeight: 720,
    textTracks: tracks,
    addTextTrack(kind, label) { const t = { kind, label, mode: 'hidden', cues: [], addCue(c) { this.cues.push(c); } }; tracks.push(t); return t; },
    play() { return Promise.resolve(); }, pause() {},
  };
  const reply = (u) => {
    const a = Object.entries(answers).find(([k]) => u.includes(k));
    return a ? a[1] : { ct: 'text/html', body: '<html></html>' };
  };
  const fetch = (input) => {
    const u = typeof input === 'string' ? input : input.url, a = reply(u);
    const res = { ok: true, headers: { get: (h) => (h === 'content-type' ? a.ct : null) }, text: () => Promise.resolve(a.body), json: () => Promise.resolve(JSON.parse(a.body)) };
    res.clone = () => res;
    return Promise.resolve(res);
  };
  class XMLHttpRequest {
    constructor() { this.l = []; this.responseType = ''; }
    open(m, u) { this.u = u; }
    addEventListener(t, f) { if (t === 'load') this.l.push(f); }
    getResponseHeader(h) { return h === 'content-type' ? reply(this.u).ct : null; }
    send() { const a = reply(this.u); this.responseText = a.body; this.response = this.responseType === 'json' ? JSON.parse(a.body) : a.body; setTimeout(() => this.l.forEach((f) => f()), 0); }
  }
  const parentWin = { postMessage: (m) => { if (m.sahrae === 'frame-options') sent.push(m.o); if (m.sahrae === 'sub-text?') listeners.message({ data: { sahrae: 'sub-text', url: m.url, text: reply(m.url).body }, source: parentWin }); } };
  const win = {
    name: '', top: {}, parent: parentWin,
    location: { hostname: 'player.example', href: 'https://player.example/embed/1', ancestorOrigins: ['https://localhost'] },
    addEventListener: (t, f) => { listeners[t] = f; },
    HTMLMediaElement: { prototype: { play() { return Promise.resolve(); } } },
    jwplayer: jw ? () => jw : undefined,
    fetch, XMLHttpRequest, URL, VTTCue: function (a, z, t) { this.startTime = a; this.endTime = z; this.text = t; },
    setInterval: (f) => intervals.push(f),
    setTimeout: (f, ms) => { timers.push(f); return timers.length; },
    Promise, JSON, Object, String, Math, Infinity, Array, Date, RegExp,
  };
  win.window = win;
  win.document = {
    readyState: 'complete', scripts: scripts.map((t) => ({ text: t, type: '' })),
    querySelectorAll: (q) => (q === 'video' ? [video] : []),
    addEventListener: () => {}, documentElement: {}, head: { appendChild() {} }, createElement: () => ({}),
  };
  vm.runInNewContext(code, win);
  return {
    win, video, sent,
    run: async () => { for (let i = 0; i < 3; i++) { await flush(); timers.splice(0).forEach((f) => { try { f(); } catch { /* */ } }); await flush(); } intervals.forEach((f) => f()); },
    fromParent: (d) => listeners.message({ data: d, source: parentWin }),
    last: () => sent[sent.length - 1],
  };
}

console.log('\nfound wherever the player keeps them');
{
  // VidFast/VidCore kind: a JW-like player with no captions list, the list fetched as JSON.
  const jw = { getQualityLevels: () => [{ label: 'Auto' }, { label: '1080p' }], getCurrentQuality: () => 0, getCaptionsList: () => [{ label: 'Off' }], getCurrentCaptions: () => 0, setCurrentCaptions() {} };
  const p = page({ jw, answers: { '/api/stream/1': { ct: 'application/json', body: JSON.stringify({ source: { file: 'https://cdn.example/m.m3u8' }, subtitles: [{ lang: 'English', file: 'https://cdn.example/s/en.vtt' }, { lang: 'Spanish', file: '/s/es.vtt' }] }) } } });
  await p.win.fetch('https://player.example/api/stream/1');
  await p.run();
  eq('a list inside a bigger answer, fetched (relative files resolved)', p.last()?.subs.map((s) => s.label), ['English', 'Spanish']);
  p.fromParent({ sahrae: 'set-subs', id: 1 });
  await p.run();
  const own = p.video.textTracks.find((t) => t.label === 'Spanish');
  eq('a pick puts it on the film, from its file', [own?.mode, own?.__sahraeOwn], ['showing', true]);
}
{
  const p = page({ answers: { '/v1/tracks?id=9': { ct: 'text/plain', body: JSON.stringify({ data: { tracks: [{ kind: 'thumbnails', file: 'https://x/t.vtt', label: 'thumbs' }, { kind: 'captions', file: 'https://x/c/1', label: 'English' }] } }) } } });
  const x = new p.win.XMLHttpRequest(); x.open('GET', 'https://player.example/v1/tracks?id=9'); x.send();
  await p.run();
  eq('through XMLHttpRequest, sent as text, thumbnails left out', p.last()?.subs.map((s) => s.label), ['English']);
}
{
  const p = page({ scripts: ['var player = new Playerjs({id:"p", file:"https://cdn.example/v.m3u8", subtitle:"[English]https://cdn.example/en.vtt,[Français]https://cdn.example/fr.srt"});'] });
  await p.run();
  eq('PlayerJS settings in the page', p.last()?.subs.map((s) => s.label), ['English', 'Français']);
}
{
  const p = page({ answers: { '/q': { ct: 'application/json', body: JSON.stringify({ sources: [{ file: 'https://cdn.example/1080.m3u8', label: '1080p' }], poster: 'https://x/p.jpg' }) } } });
  await p.win.fetch('https://player.example/q');
  await p.run();
  eq('qualities and posters are not taken for subtitles', p.last()?.subs?.length || 0, 0);
}

console.log('\nSahrae\'s own, when a server has none');
{
  const p = page();
  await p.run();
  eq('nothing to offer at first', p.last()?.subs?.length || 0, 0);
  p.fromParent({ sahrae: 'sub-files', list: [{ label: 'English', url: 'https://subs5.strem.io/a' }, { label: 'Swahili', url: 'https://subs5.strem.io/b' }, { label: 'Bad', url: 'javascript:alert(1)' }] });
  await p.run();
  eq('offered (only web addresses)', p.last()?.subs.map((s) => s.label), ['English', 'Swahili']);
  p.fromParent({ sahrae: 'set-subs', id: 0 });
  await p.run();
  eq('picked: shown on the film', p.video.textTracks.find((t) => t.label === 'English')?.mode, 'showing');
  p.fromParent({ sahrae: 'set-subs', id: -1 });
  eq('Off: hidden', p.video.textTracks.find((t) => t.label === 'English')?.mode, 'disabled');
}
{
  const jw = { getQualityLevels: () => [{ label: 'Auto' }, { label: '720p' }], getCurrentQuality: () => 0, getCaptionsList: () => [{ label: 'Off' }, { label: 'English' }], getCurrentCaptions: () => 0, setCurrentCaptions(i) { this.c = i; } };
  const p = page({ jw });
  p.fromParent({ sahrae: 'sub-files', list: [{ label: 'Swahili', url: 'https://subs5.strem.io/b' }] });
  await p.run();
  eq('a player with its own keeps its own list', p.last()?.subs.map((s) => s.label), ['English']);
  p.fromParent({ sahrae: 'set-subs', id: 1 });
  eq('and its own pick', jw.c, 1);
}

console.log('\nanime: the player lists tracks but no English, or the wrong cut');
{
  const srt = (last) => '1\n00:00:01,000 --> 00:00:02,000\nHello ' + last + '\n\n2\n00:' + last + ',000 --> 00:' + last + ',900\nEnd';
  const p = page({ answers: { '/short': { ct: 'text/plain', body: srt('21:55') }, '/fits': { ct: 'text/plain', body: srt('43:10') } } });
  const t = (label, mode = 'disabled') => { const x = p.video.addTextTrack('subtitles', label); x.mode = mode; return x; };
  t('Off'); await p.run();
  eq('a stand-in named Off is no subtitle', p.last()?.subs?.length || 0, 0);
  t('Japanese');
  p.fromParent({ sahrae: 'sub-files', list: [{ label: 'English', url: 'https://subs5.strem.io/short', alts: ['https://subs5.strem.io/short', 'https://subs5.strem.io/fits'] }] });
  await p.run();
  eq('Japanese alone: English added', p.last()?.subs.map((s) => s.label), ['Japanese', 'English']);
  p.fromParent({ sahrae: 'set-subs', id: p.last().subs[1].id });
  await p.run(); await p.run();
  const own = p.video.textTracks.find((x) => x.__sahraeOwn);
  eq('the file as long as the video is the one shown', [own?.mode, own?.cues[0]?.text], ['showing', 'Hello 43:10']);
  eq('and marked as on', p.last().sOn, p.last().subs[1].id);
  p.fromParent({ sahrae: 'sub-shift', id: 5 });
  eq('half a second later', own.cues[0].startTime, 1.5);
  p.fromParent({ sahrae: 'sub-shift', id: 0 });
  eq('and back', own.cues[0].startTime, 1);
  own.cues.length = 0; await p.run();
  eq('put back when the stream wipes it', own.cues[0]?.text, 'Hello 43:10');
  own.mode = 'disabled'; await p.run();
  eq('put back when the player turns it off', own.mode, 'showing');
  p.fromParent({ sahrae: 'set-subs', id: 0 }); await p.run();
  eq('another language: Sahrae\'s goes away', [own.mode, p.video.textTracks.find((x) => x.label === 'Japanese').mode], ['disabled', 'showing']);
}

{
  // A Japanese list timed to the video, an English file 3.8 s early, and one cut for adverts.
  const T = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23);
  let x = 7; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const lines = []; for (let at = 20; at < 2550; at += 3 + rnd() * 7) lines.push([at, at + 1 + rnd() * 2]);
  const vtt = (w, move) => 'WEBVTT\n\n' + lines.map(([a, z], i) => T(a + move(a)) + ' --> ' + T(z + move(a)) + '\n' + w + i).join('\n\n');
  const p = page({ answers: { '/list': { ct: 'application/json', body: JSON.stringify({ subtitles: [{ display: 'Japanese', url: 'https://cdn.example/ja.vtt' }, { display: 'English', url: 'https://cdn.example/tv.vtt' }] }) },
    'ja.vtt': { ct: 'text/vtt', body: vtt('J', () => 0) }, 'tv.vtt': { ct: 'text/vtt', body: vtt('T', (a) => (a > 1200 ? -12 : -1)) }, '/early': { ct: 'text/plain', body: vtt('E', () => -3.8) } } });
  await p.win.fetch('https://player.example/list');
  p.fromParent({ sahrae: 'sub-files', list: [{ label: 'English', url: 'https://subs5.strem.io/early', alts: ['https://subs5.strem.io/early'] }] });
  await p.run();
  p.fromParent({ sahrae: 'set-subs', id: p.last().subs.find((s) => s.label === 'English').id });
  for (let i = 0; i < 4; i++) await p.run();
  const own = p.video.textTracks.find((t) => t.__sahraeOwn);
  eq('the steady file is chosen and moved onto the speech', [own?.cues[0]?.text, Math.abs((own?.cues[50]?.startTime ?? 0) - lines[50][0]) < 0.11], ['E0', true]);
}

console.log('\nthe catalogue');
const ans = { subtitles: [
  { url: 'https://subs5.strem.io/x/1', lang: 'spa' }, { url: 'https://subs5.strem.io/x/2', lang: 'eng' }, { url: 'https://subs5.strem.io/x/3', lang: 'eng' },
  { url: 'https://subs5.strem.io/x/4', lang: 'pob' }, { url: 'https://evil.example/x', lang: 'fra' }, { url: 'https://subs5.strem.io/x/5', lang: 'swa' },
] };
eq('one per language, English first, then the one chosen before, then A to Z; other hosts refused', pickSubs(ans, 'swahili').map((s) => s.label), ['English', 'Swahili', 'Portuguese (Brazil)', 'Spanish']);
eq('the most downloaded English file kept', pickSubs(ans)[0].url, 'https://subs5.strem.io/x/2');
eq('an episode\'s address', subsUrl('tt1064899', 'tv', 1, 2), 'https://opensubtitles-v3.strem.io/subtitles/series/tt1064899:1:2.json');
eq('a film\'s', subsUrl('tt0111161', 'movie'), 'https://opensubtitles-v3.strem.io/subtitles/movie/tt0111161.json');
eq('no IMDb id, no asking', subsUrl(null, 'movie'), null);
eq('labels', [subLabel('eng'), subLabel('fas'), subLabel('zzz')], ['English', 'Persian', 'ZZZ']);
const pm = readFileSync('./src/components/PlayerModal.tsx', 'utf8');
eq('the player fetches them for what is playing and passes them down', /fetchSubFiles\(subsUrl\(imdb,/.test(pm) && /\$\{refreshKey\}` : null, ownSubs\)/.test(pm), true);
eq('series get their IMDb id from TMDB', /keywords,external_ids&/.test(readFileSync('./src/services/tmdb.ts', 'utf8')), true);

console.log('\ncaptions off on every YouTube picture');
eq('the address flag', NO_CC, 'cc_load_policy=0');
for (const [f, n] of [['src/components/PlayerModal.tsx', 'trailer'], ['src/components/ui/VideoCard.tsx', 'video card'], ['src/components/PodcastsHome.tsx', 'podcast video'], ['src/components/FlowChannelsView.tsx', 'Flow']]) {
  const s = readFileSync('./' + f, 'utf8');
  eq(n + ': flag and API off', s.includes('${NO_CC}') && s.includes('keepCaptionsOff('), true);
}
const um = readFileSync('./src/hooks/useMusic.tsx', 'utf8');
eq('music videos: dropped as each song starts', /ccOffRef\.current !== ytIdRef\.current/.test(um) && (um.match(/cc_load_policy=0/g) || []).length >= 3, true);
const ma = readFileSync('./android-overlay/app/src/main/java/com/sahrae/entertainment/MainActivity.java', 'utf8');
eq('apps: the caption layer hidden in every YouTube frame but live news (its CC button stays)', ma.includes(".ytp-caption-window-container,.caption-window{display:none!important}") && ma.includes("indexOf('/embed/live_stream')!==0"), true);

console.log('\nthe servers, in the owner\'s order');
const pool = JSON.parse(readFileSync('./src/data/servers.json', 'utf8'));
eq('VidCore, VidFast, VidLink Pro, VidNest first', pool.servers.slice(0, 4).map((s) => s.id), ['vidcore', 'vidfast', 'vidlink', 'vidnest']);
eq('CinemaOS and Mapple gone, and listed as retired', [pool.servers.some((s) => ['cinemaos', 'mapple'].includes(s.id)), pool.retired.filter((r) => ['cinemaos', 'mapple'].includes(r.id)).length], [false, 2]);
eq('the lead order matches', /OWNER_LEADS = \['vidcore', 'vidfast', 'vidlink', 'vidnest',/.test(readFileSync('./src/services/serverPoolRank.ts', 'utf8')), true);

console.log('\nthe same buttons in the same places on every server');
const bar = pm.slice(pm.indexOf('data-bar="langs"') - 400, pm.indexOf('data-bar="quality"') + 600);
eq('one Audio & Subtitles button and one Quality button, in that order', [(pm.match(/data-bar="langs"/g) || []).length, (pm.match(/data-bar="quality"/g) || []).length, pm.indexOf('data-bar="langs"') < pm.indexOf('data-bar="quality"')], [1, 1, true]);
eq('neither depends on what the server offers', /\{trackReach && \(\s*<button/.test(bar) && /\{appControls && \(\s*<button/.test(bar), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
