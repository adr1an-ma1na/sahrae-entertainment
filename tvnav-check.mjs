/**
 * Geometry tests for the TV D-pad picker.
 *
 * Runs the app's own src/tv/spatialPick.ts against a layout
 * shaped like the real app: a sidebar, stacked horizontal poster rails, and a
 * bottom row. These are the moves a remote makes constantly, and the failure
 * they catch — diagonal drift between rails — is what makes D-pad navigation
 * feel unusable.
 */
const { pickInDirection: fullPick, pickGrouped, anyInDirection, takeHeldPress, pickOnPage, HELD_STEP_MS, STALE_PRESS_MS, glideFor, averageFrame } = await import('./src/tv/spatialPick.ts');
const rectOf = (e) => e.rect;
const pickInDirection = (current, dir, candidates) => fullPick(current, dir, candidates, rectOf);

const box = (id, left, top, w, h) => ({ id, rect: { left, top, right: left + w, bottom: top + h } });

// A 1920x1080 TV layout: 256px sidebar, two poster rails, a bottom action row.
// Posters are 200x300 with 20px gutters; rail 2 is deliberately offset so a
// centre-distance algorithm would drift diagonally into it.
const els = [
  box('nav-home',   0,  200, 256, 56),
  box('nav-movies', 0,  270, 256, 56),
  box('nav-series', 0,  340, 256, 56),

  box('r1c1', 300, 200, 200, 300),
  box('r1c2', 520, 200, 200, 300),
  box('r1c3', 740, 200, 200, 300),

  box('r2c1', 360, 560, 200, 300),   // offset right by 60px vs rail 1
  box('r2c2', 580, 560, 200, 300),
  box('r2c3', 800, 560, 200, 300),

  box('btn-a', 300, 940, 150, 50),
  box('btn-b', 470, 940, 150, 50),
];
const byId = (id) => els.find((e) => e.id === id);

let pass = 0, fail = 0;
const check = (from, dir, want) => {
  const got = pickInDirection(byId(from), dir, els);
  const gotId = got ? got.id : null;
  if (gotId === want) { pass++; console.log(`  ok   ${from} + ${dir.padEnd(5)} -> ${gotId}`); }
  else { fail++; console.log(`  FAIL ${from} + ${dir.padEnd(5)} -> ${gotId}, want ${want}`); }
};

console.log('\n[along a rail]');
check('r1c1', 'right', 'r1c2');
check('r1c2', 'right', 'r1c3');
check('r1c3', 'left',  'r1c2');
check('r1c1', 'left',  'nav-home');   // off the rail → into the sidebar

console.log('\n[between rails — the diagonal-drift case]');
// r1c1 spans x 300-500. r2c1 spans 360-560 (overlaps), r2c2 spans 580-780 (no overlap).
// Centre-distance alone would have been tempted by r2c2; overlap must win.
check('r1c1', 'down', 'r2c1');
check('r1c2', 'down', 'r2c2');
check('r1c3', 'down', 'r2c3');
check('r2c2', 'up',   'r1c2');

console.log('\n[rails to controls and back]');
check('r2c1', 'down', 'btn-a');
check('btn-a', 'up',  'r2c1');
check('btn-a', 'right', 'btn-b');

console.log('\n[sidebar]');
check('nav-home', 'down', 'nav-movies');
check('nav-movies', 'up', 'nav-home');
check('nav-home', 'right', 'r1c1');

console.log('\n[edges never crash]');
check('nav-home', 'up', null);
check('r1c3', 'right', null);
check('btn-b', 'down', null);

// The music player on a TV (1920 canvas, MusicPlayer.tsx): the minimise button at
// the top left, the Song/Video switch centred under it, the artwork (not
// focusable), then the progress bar across the column. Down from minimise
// reached the progress bar and skipped the switch (owner, 2026-11-01).
console.log('\n[the music player on a TV]');
const np = [
  box('minimise', 396, 40, 44, 44),
  box('switch', 560, 110, 200, 44),
  box('scrubber', 396, 760, 520, 20),
  box('like', 872, 700, 40, 40),
  box('stop', 1480, 40, 44, 44),
];
const npPick = (from, dir) => pickInDirection(np.find((e) => e.id === from), dir, np)?.id ?? null;
const sameNp = (name, got, want) => { if (got === want) { pass++; console.log('  ok   ' + name); } else { fail++; console.log(`  FAIL ${name}: got ${got}, want ${want}`); } };
sameNp('down from minimise: the Song/Video switch, not the progress bar', npPick('minimise', 'down'), 'switch');
sameNp('down from the switch: the progress bar, the next control in the column', npPick('switch', 'down'), 'scrubber');
sameNp('up from the progress bar: the like button, not stuck', npPick('scrubber', 'up'), 'like');
sameNp('up from the switch: back to minimise', npPick('switch', 'up'), 'minimise');

// The TV screen size (src/tv/tvViewport.ts): a TV cannot zoom, so the app
// lays the page out on a full-HD canvas and the WebView fits it to the screen.
const { tvLayoutWidth, tvZoom, stepZoom, TV_DEFAULT_ZOOM, TV_ZOOMS } = await import('./src/tv/tvViewport.ts');
const same = (name, got, want) => { if (got === want) { pass++; console.log('  ok   ' + name); } else { fail++; console.log(`  FAIL ${name}: got ${got}, want ${want}`); } };
console.log('\nthe TV screen size');
same('100% is the standard', TV_DEFAULT_ZOOM, 100);
same('100% is a full-HD page, 1920 px wide, whatever the TV reports', tvLayoutWidth(100), 1920);
same('90% fits more: 2133 px', tvLayoutWidth(90), 2133);
same('75% fits the most: 2560 px', tvLayoutWidth(75), 2560);
same('125% is larger: 1536 px', tvLayoutWidth(125), 1536);
same('150% is the largest: 1280 px', tvLayoutWidth(150), 1280);
same('no size given means the standard', tvLayoutWidth(0), 1920);
same('nothing chosen yet (no storage here) means the standard', tvZoom(), 100);
same('the choices run from 75% to 150%', TV_ZOOMS.join(','), '75,80,90,100,110,125,150');
same('zoom in from 100%: 110%', stepZoom(100, 1), 110);
same('zoom out from 100%: 90%', stepZoom(100, -1), 90);
same('zoom in stops at 150%', stepZoom(150, 1), 150);
same('zoom out stops at 75%', stepZoom(75, -1), 75);
same('an old size (70%) steps from the standard', stepZoom(70, 1), 110);


// Smoothness on a TV (owner, 2026-11-14: "draggy"). The remote scrolls rows and
// the details page a step each frame; a browser smooth scroll on top made the
// posters trail the ring by 150 px. Blur behind badges re-blurred every frame.
{
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('./src/index.css', import.meta.url), 'utf8');
  same('TV: no element eases its own scroll', css.includes('html.tv-mode * { scroll-behavior: auto !important; }'), true);
  same('TV: no blur behind anything', /html\.tv-mode \[class\*="backdrop-blur"\] \{[^}]*backdrop-filter: none !important/.test(css), true);
  const nav = readFileSync(new URL('./src/tv/spatialNavigation.ts', import.meta.url), 'utf8');
  same('TV: no vibration call on each press', nav.includes('if (!onTelevision()) haptics.select();'), true);
  const pm = readFileSync(new URL('./src/components/PlayerModal.tsx', import.meta.url), 'utf8');
  same('details: the cast can be walked through by remote', /key=\{actor\.id\} tabIndex=\{0\} data-tv-focusable/.test(pm), true);
  same('details: trailers can be opened by remote', /key=\{v\.id\} role="button" tabIndex=\{0\} data-tv-focusable/.test(pm), true);
  same('details: no eased scroll back to the picture on a TV', pm.includes("behavior: tv ? 'auto' : 'smooth'") && !pm.includes("scrollTo({top: 0, behavior: 'smooth'})"), true);
}


// Back returns to where the remote was; the TV shows what the remote is on.
{
  const { readFileSync } = await import('node:fs');
  const nav = readFileSync(new URL('./src/tv/spatialNavigation.ts', import.meta.url), 'utf8');
  same('each layer remembers its last control', nav.includes('const lastPlace = new WeakMap<ParentNode, Place>()') && nav.includes('rememberPlace(el);'), true);
  same('nothing focused after a layer closes: back to that control', nav.includes('requestAnimationFrame(restorePlace);'), true);
  same('only after a key, never after a touch', nav.includes('if (!tvMode || !lastInputWasKey || pointerOut()) return;'), true);
  same('the remote announces where it lands, on a TV', nav.includes("window.dispatchEvent(new CustomEvent('sahrae:tv-focused', { detail: el }))"), true);
  same('pictures near the remote are fetched ahead', nav.includes("img.loading = 'eager';"), true);
  const card = readFileSync(new URL('./src/components/PosterCard.tsx', import.meta.url), 'utf8');
  same('a poster has a preview and a name while its picture loads', card.includes('data-tv-preview') && card.includes('poster-card-ph'), true);
  const app = readFileSync(new URL('./src/App.tsx', import.meta.url), 'utf8');
  same('the large preview is for televisions only', app.includes('{isTelevision() ? <TvFocusPreview /> : <HoverPreview />}'), true);
}

// 3D motion (owner, 2026-11-17).
{
  const { readFileSync } = await import('node:fs');
  const nav = readFileSync(new URL('./src/tv/spatialNavigation.ts', import.meta.url), 'utf8');
  same('the opening keeps the remote while it is on screen', nav.includes("if (document.querySelector('.hz:not(.hz-out)')) return;"), true);
  const css = readFileSync(new URL('./src/index.css', import.meta.url), 'utf8');
  same('a page swing leaves no transform behind (fill: backwards)', /.tab-in { animation: tab-in [^;]*backwards;/.test(css), true);
  same('only the poster in hand is a 3D layer', css.includes('.poster-card.is-tilted > div:first-child { transform:'), true);
  same('weak phones: a plain fade between pages', /html.low-gfx .tab-in { animation: tab-fade/.test(css), true);
}


// The remote opens only the shelves that can change the answer (spatialPick.ts). It must
// always land exactly where measuring everything would: thousands of random pages of
// shelves scrolled to random places, a side menu, a grid, and loose buttons.
{
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let measured = 0, asked = 0, wrong = 0, anyWrong = 0;
  for (let page = 0; page < 1500; page++) {
    const groups = [], all = [];
    const add = (items, box) => { groups.push({ items, box: () => box }); all.push(...items); };
    const side = Array.from({ length: 12 }, (_, i) => box('s' + i, 10, 60 + i * (50 + rnd(6)) - rnd(200), 280, 44));
    add(side, { left: 0, right: 318, top: -Infinity, bottom: Infinity });
    let y = 100 - rnd(3000);
    for (let r = 0; r < 8; r++) {
      const h = 120 + rnd(260), w = 120 + rnd(200), x0 = 340 - rnd(2400), gap = 8 + rnd(30);
      const row = Array.from({ length: 4 + rnd(16) }, (_, i) => box('r' + r + 'c' + i, x0 + i * (w + gap), y + rnd(6), w, h));
      add(row, { left: -Infinity, right: Infinity, top: y, bottom: y + h + 6 });
      y += h + 10 + rnd(140);
    }
    const gw = 200 + rnd(200), grid = Array.from({ length: 12 }, (_, i) => box('g' + i, 340 + (i % 4) * (gw + 16), y + Math.floor(i / 4) * 170, gw, 150));
    add(grid, { left: 340, right: 340 + 4 * (gw + 16), top: y, bottom: y + 3 * 170 });
    const loose = Array.from({ length: 6 }, (_, i) => box('l' + i, 330 + rnd(1500), rnd(2600) - 600, 40 + rnd(200), 30 + rnd(40)));
    add(loose, null);
    for (let k = 0; k < 8; k++) {
      const from = all[rnd(all.length)], dir = ['up', 'down', 'left', 'right'][rnd(4)];
      let n = 0;
      const got = pickGrouped(from, dir, groups, (e) => { n++; return e.rect; });
      if (got !== pickInDirection(from, dir, all)) wrong++;
      if (anyInDirection(from, dir, groups, rectOf) !== (pickInDirection(from, dir, all) !== null)) anyWrong++;
      measured += n; asked += all.length;
    }
  }
  same('12,000 presses on random pages: the same control every time', wrong, 0);
  same('and the same answer to "is there anything that way"', anyWrong, 0);
  same('measuring less than half of the controls (a real page: far fewer)', measured < asked / 2, true);
}
console.log('\nholding an arrow down');
same('one move at a time', takeHeldPress(1000, 999, 1000 - HELD_STEP_MS + 5), false);
same('the next when the last has had its time', takeHeldPress(1000, 999, 1000 - HELD_STEP_MS), true);
same('a press that waited too long is dropped, never played late', takeHeldPress(1000, 1000 - STALE_PRESS_MS - 1, 0), false);

console.log('\nthe slide suits the screen');
same('a screen that keeps up: the full slide', [glideFor(17, false), glideFor(17, true)].join(), '170,80');
same('a slower one: a shorter slide, none when held', [glideFor(30, false), glideFor(30, true)].join(), '94,0');
same('one that cannot: straight there', [glideFor(50, false), glideFor(50, true)].join(), '0,0');
same('one late frame does not decide it', glideFor(averageFrame(17, 100), false), 170);

// The side menu is for Left only, as on Netflix (found 2026-12-04: Down from Home's Play
// button landed in the menu, whose items were nearer than the first row).
{
  console.log('\nthe side menu');
  const menu = Array.from({ length: 16 }, (_, i) => box('m' + i, 10, 60 + i * 60, 280, 48));
  const hero = [box('play', 380, 640, 160, 60), box('trailer', 560, 640, 160, 60)];
  const row = Array.from({ length: 9 }, (_, i) => box('p' + i, 380 + i * 210, 980, 190, 285));
  const low = [box('chip', 900, 1900, 120, 40)];
  const groups = [{ menu: true, items: menu, box: () => ({ left: 0, right: 318, top: -Infinity, bottom: Infinity }) }, { items: hero, box: () => null }, { items: row, box: () => ({ left: -Infinity, right: Infinity, top: 975, bottom: 1270 }) }, { items: low, box: () => null }];
  const at = (id) => [...menu, ...hero, ...row, ...low].find((e) => e.id === id);
  const ways = { back: () => at('p3'), section: () => at('m2') };
  const go = (id, dir, w = ways) => pickOnPage(at(id), dir, groups, rectOf, w)?.id ?? null;
  same('Down from Play: the first row, not the menu beside it', go('play', 'down'), 'p0');
  same('Up from the row: back to Play', go('p0', 'up'), 'play');
  same('Left from the first of a row: the menu, on the section you are in', go('p0', 'left'), 'm2');
  same('Right from the menu: back to where you were', go('m9', 'right'), 'p3');
  same('nowhere to go back to: the nearest on the page', go('m9', 'right', { back: () => null, section: () => null }), 'play');
  same('Down in the menu stays in the menu', go('m9', 'down'), 'm10');
  same('Down past the end of the menu: nothing, not the page', go('m15', 'down'), null);
  same('Right at the end of a row: it is the end, not another row', go('p8', 'right'), null);
}

// The TV's menu along the top (TvTopNav, owner 2026-12-10: "like Netflix ... no sidebar").
{
  console.log('\nthe menu along the top');
  const menu = ['search', 'home', 'movies', 'series', 'tv'].map((id, i) => box(id, 300 + i * 140, 30, 120, 48));
  const hero = [box('play', 60, 640, 160, 60), box('trailer', 240, 640, 160, 60)];
  const row = Array.from({ length: 9 }, (_, i) => box('p' + i, 60 + i * 210, 980, 190, 285));
  const groups = [{ menu: true, top: true, items: menu, box: () => ({ left: -Infinity, right: Infinity, top: 20, bottom: 90 }) }, { items: hero, box: () => null }, { items: row, box: () => ({ left: -Infinity, right: Infinity, top: 975, bottom: 1270 }) }];
  const at = (id) => [...menu, ...hero, ...row].find((e) => e.id === id);
  const ways = { back: () => at('p3'), section: () => at('home') };
  const go = (id, dir, w = ways) => pickOnPage(at(id), dir, groups, rectOf, w)?.id ?? null;
  same('Up from Play: the menu, on the section you are in', go('play', 'up'), 'home');
  same('Up from the row: Play first, not the menu', go('p0', 'up'), 'play');
  same('sideways along the menu', [go('home', 'right'), go('home', 'left')].join(), 'movies,search');
  same('Down from the menu: back to where you were', go('movies', 'down'), 'p3');
  same('nowhere to go back to: the nearest below on the page', go('movies', 'down', { back: () => null, section: () => null }), 'trailer');
  same('Up from the menu: nothing', go('home', 'up'), null);
  same('Left from the first of a row stays on the page', go('p0', 'left'), null);
  same('the end of the menu is its end', go('tv', 'right'), null);
}

// Work that can wait, waits for the remote to rest (src/tv/restful.ts).
{
  const { restLeft, REST_MS, LONGEST_MS } = await import('./src/tv/restful.ts');
  console.log('\nshelves are built between presses');
  same('no remote in use: at once', restLeft(5000, 0, 5000), 0);
  same('just pressed: the whole pause', restLeft(5000, 5000, 5000), REST_MS);
  same('rested: now', restLeft(5000 + REST_MS, 5000, 5000), 0);
  same('never kept waiting longer than this, however long the button is held', restLeft(5000 + LONGEST_MS, 5000 + LONGEST_MS, 5000), 0);
}
// Sections kept for the way back (src/services/keepScreens.ts).
{
  const { keepAfter, keepLimit } = await import('./src/services/keepScreens.ts');
  console.log('\nsections kept for the way back');
  const go = (list, max) => list.reduce((k, t) => keepAfter(k, t, max), []).join();
  same('the last ones visited, the newest first', go(['home', 'movies', 'music'], 5), 'music,movies,home');
  same('Live TV, Sports and Flow Channels are never kept: leaving them stops what is playing', go(['home', 'sports', 'tv', 'channels', 'movies'], 5), 'movies,home');
  same('Home is the last to be let go', go(['home', 'movies', 'series', 'music'], 3), 'music,series,home');
  same('a small phone keeps two, a TV five, the rest four', [keepLimit(3, false), keepLimit(2, true), keepLimit(8, false), keepLimit(0, false)].join(), '2,5,4,4');
}
// What the measurements of 2026-12-04 found, so it does not come back.
{
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('./src/index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const nav = readFileSync(new URL('./src/tv/spatialNavigation.ts', import.meta.url), 'utf8');
  const app = readFileSync(new URL('./src/App.tsx', import.meta.url), 'utf8');
  console.log('\nthe TV stays smooth');
  same('posters hold still under the remote', css.includes('html.tv-mode [data-tv-preview], html.tv-mode [data-tv-preview] * { transition: none !important; }'), true);
  same('rows away from the screen are not drawn', css.includes('html.tv-mode .tv-row { content-visibility: auto;') && css.includes('html.tv-mode .tv-grid > * { content-visibility: auto;'), true);
  same('a hundred "Live" dots do not pulse', css.includes('html.tv-mode main .animate-pulse { animation: none !important; }'), true);
  same('a kept section is skipped, by nothing its contents inherit', /\.tab-kept \{[^}]*content-visibility: hidden; \}/.test(css) && !/\.tab-kept \{[^}]*(visibility: hidden;[^}]*pointer|pointer-events|opacity)/.test(css), true);
  same('walking the side menu never scrolls the page', nav.includes("if (!sp && el.closest('.tv-full, .tv-rail, .tv-top')) dy = 0;"), true);
  same('back in a kept section, the remote knows what is on it', nav.includes('section !== cachedSection'), true);
  same('a remote can leave a search box', nav.includes('!(onTelevision() && leavesField(active, dir))'), true);
  same('never onto a greyed-out button', nav.includes("if (el.matches(':disabled')) return false;"), true);
  same('a press opens only the shelves it needs', nav.includes('pickOnPage(current, dir, cachedGroups, rectOf, menuWays)'), true);
  same('asking what lies on top only where a picture lies there', nav.includes('if (!under) return true;'), true);
  same('the menu answers before the section is built', app.includes('setMenuTab(tab);') && app.includes('startTransition(() => {'), true);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
