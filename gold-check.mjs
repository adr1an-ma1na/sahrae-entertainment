// node --experimental-strip-types gold-check.mjs
// The title gold (owner, 2026-12-09: the gold of a film-title picture "entirely across
// the app ... the texture ... the sizes, articles", then "go with the deco capitals").
import { readFileSync, existsSync } from 'node:fs';
import { GOLD, INITIAL, NAME_FACE, goldSvg, metalPalette, titleParts } from './src/services/goldCore.ts';

let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  ok', name); } else { fail++; console.log('  FAIL', name, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const shape = (ps) => ps.map((p) => (p.t ? `${p.t}@${Math.round(p.size)}` : `[${p.stack.join('/')}]@${Math.round(p.size)}`));

console.log('\nthe sizes, as on a film title');
eq('SAHRAE: a large S, then AHRAE', shape(titleParts('SAHRAE')), ['S@134', 'AHRAE@100']);
eq('short words set small and stacked', shape(titleParts('Top picks for you')), ['T@134', 'op picks@100', '[for/you]@46']);
eq('a title that starts with one', shape(titleParts('The weekend')), ['[The]@46', 'W@134', 'eekend@100']);
eq('one between the large words', shape(titleParts('Jump back in')), ['J@134', 'ump back@100', '[in]@46']);
eq('more than two short words: stacked in twos', shape(titleParts('Made for you and the family')).filter((s) => s.startsWith('[')), ['[for/you]@46', '[and/the]@46']);
eq('only the first letter is enlarged', titleParts('Because you watched Dune').filter((p) => p.size === 100 * INITIAL).length, 1);
eq('nothing but short words: set large', shape(titleParts('For you')), ['F@134', 'or you@100']);
eq('words in a sentence: one size', shape(titleParts('One app.', 100, true)), ['One app.@100']);
eq('titles keep their own case; the name stays capitals (owner: "we dont need everything big caps")', [shape(titleParts('Jump back in'))[1], shape(titleParts('SAHRAE'))[1]], ['ump back@100', 'AHRAE@100']);
eq('Kiswahili short words too', shape(titleParts('Filamu za wiki hii')).length > 1, true);

console.log('\nthe metal, in each theme');
const css = read('src/index.css');
const vars = [...css.matchAll(/--logo-1: (#[0-9A-Fa-f]{6});\s*--logo-2: (#[0-9A-Fa-f]{6});\s*--logo-3: #[0-9A-Fa-f]{6};\s*--logo-hi: (#[0-9A-Fa-f]{6});\s*--logo-deep: (#[0-9A-Fa-f]{6});/g)].map((m) => ({ g1: m[1], g2: m[2], hi: m[3], deep: m[4] }));
eq('every theme\'s colours read', vars.length >= 10, true);
const golden = vars.filter((v) => metalPalette(v) === GOLD).length;
eq('the golden themes get the picture\'s gold exactly', golden >= 4, true);
eq('the default theme is one of them', metalPalette(vars[0]), GOLD);
const indigo = metalPalette({ hi: '#E8ECFF', g1: '#7D8FF5', g2: '#4F5FD8', deep: '#2A3890' });
eq('another theme gets the same polish in its own colour', [indigo !== GOLD, indigo.face.length, indigo.face[4]], [true, 10, '#7D8FF5']);
eq('missing colours: gold', metalPalette({}), GOLD);

console.log('\nthe drawing: raised, chiselled, drawn once');
const measure = (t, size, ls = 0) => ({ w: t.length * size * 0.62 + ls * t.length, cap: size * 0.72 });
const out = goldSvg(titleParts('SAHRAE'), { measure, fontData: 'data:font/woff2;base64,AAAA', sub: 'ENTERTAINMENT' });
eq('the lettering travels inside it (an image cannot fetch fonts)', out.svg.includes("@font-face{font-family:'SahraeTitle';font-weight:100 900;src:url(data:font/woff2;base64,AAAA)"), true);
eq('bronze depth beneath each letter, kept shallow', (out.svg.match(/fill="url\(#d\)"/g) || []).length, 2 * 7);
eq('a dark rim, a chiselled lit face, a cut edge and a brushed grain', ['stroke="#2a1603"', '<feSpecularLighting', 'operator="out" result="edge"', '<feTurbulence'].every((x) => out.svg.includes(x)), true);
eq('one even light gold, no dark line across it (owner: "a uniform gold that is light")', out.svg.includes('<stop offset="0.5" stop-color="#ffd66a"/>') && !/stop-color="#(5e3509|b9721a)"/.test(out.svg), true);
const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
eq('every stop of the face is light gold', Math.min(...GOLD.face.map(lum)) > 0.6, true);
eq('other themes: the same even light metal, no dark stop', Math.min(...metalPalette({ hi: '#E8ECFF', g1: '#7D8FF5', g2: '#4F5FD8', deep: '#2A3890' }).face.map(lum)) > 0.3, true);
eq('an engraved groove inside each heavy stroke (as on the picture)', (out.svg.match(/operator="erode"/g) || []).length === 2 && out.svg.includes('in2="i2" operator="out" result="ring"'), true);
eq('titles in the morning\'s Fraunces settings (owner: "the older font we had")', out.svg.includes("font-weight:100 900;src:url(") && out.svg.includes('font-family="SahraeTitle" font-weight="620"') && out.svg.includes("font-variation-settings:'SOFT' 40, 'WONK' 0, 'opsz' 36"), true);
const nameOut = goldSvg(titleParts('SAHRAE'), { measure, fontData: 'x', face: NAME_FACE });
eq('the name in the morning\'s Outfit: heaviest weight, tightly tracked', nameOut.svg.includes('font-family="SahraeName" font-weight="800"') && nameOut.svg.includes('letter-spacing="-5"') && !nameOut.svg.includes('font-variation-settings'), true);
eq('the app picks the name\'s lettering for the wordmark only', read('src/components/ui/GoldTitle.tsx').includes("const isName = (text: string) => text === 'SAHRAE' || text === 'S';"), true);
eq('the buttons start in the same light gold', css.includes('--gm-4: #ffd66a;') && !css.includes('var(--gm-2) 62%, var(--gm-3)'), true);
eq('the scroll and ENTERTAINMENT under the name', out.svg.includes('>ENTERTAINMENT</text>') && (out.svg.match(/stroke-linecap="round"/g) || []).length === 4, true);
eq('nothing in it moves (a moving part would redraw the light every frame)', /<animate|@keyframes|animation/.test(out.svg), false);
eq('a sensible shape, sparkle spots inside it', [out.w > out.h, out.glints.every(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1)], [true, true]);
const odd = goldSvg(titleParts('Tom & Jerry <3'), { measure, fontData: 'x' });
eq('titles are written safely', odd.svg.includes('&amp;') && odd.svg.includes('&lt;3') && !odd.svg.includes('<3'), true);

console.log('\nacross the app');
const gt = read('src/components/ui/GoldTitle.tsx'), lux = read('src/components/ui/Lux.tsx');
eq('the lettering ships with the app (works offline and on a TV)', gt.includes("from '@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2?inline'") && gt.includes("from '@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2?inline'") && existsSync('node_modules/@fontsource-variable/outfit/LICENSE') && existsSync('node_modules/@fontsource-variable/fraunces/LICENSE'), true);
eq('each title drawn once and kept', gt.includes('const cache = new Map') && gt.includes('URL.createObjectURL(new Blob([out.svg]'), true);
eq('redrawn in the new colours when the theme changes', gt.includes("attributeFilter: ['class', 'data-mode']"), true);
eq('ready before the first title', read('src/main.tsx').includes('void primeGold();'), true);
for (const [file, needle] of [['src/components/Sidebar.tsx', '<GoldTitle text="SAHRAE" sparkle'], ['src/components/Navbar.tsx', '<GoldTitle text="SAHRAE"'], ['src/App.tsx', '<GoldTitle text="SAHRAE"'], ['src/components/Onboarding.tsx', 'sub="ENTERTAINMENT"'], ['src/components/SignInGate.tsx', '<GoldTitle text="SAHRAE"'], ['src/components/SplashIntro.tsx', '<GoldTitle text={WORD} className="hz-gold" />']]) {
  eq(`the name in ${file.split('/').pop()}`, read(file).includes(needle), true);
}
eq('no plain gold wordmark left', /className="text-gold[^"]*">SAHRAE/.test([read('src/components/Sidebar.tsx'), read('src/components/Navbar.tsx'), read('src/App.tsx'), read('src/components/Onboarding.tsx'), read('src/components/SignInGate.tsx')].join('')), false);
eq('section and chapter titles lettered in it', lux.includes('<GoldTitle text={title} className="h-[30px] md:h-[38px]" />') && lux.includes('<GoldTitle text={title} className="h-[48px] md:h-[72px]" />'), true);
eq('the buttons in the same metal and capitals', !/\.btn-gold, \.lux-btn \{\n  font-family/.test(css) && css.includes('background-image: var(--gm-brush), var(--gm-face);'), true);
eq('bronze depth beneath the buttons', css.includes('0 2px 0 var(--gm-side-1),\n    0 3px 0 var(--gm-side-2)'), true);
eq('sparkles only turn and fade, and rest on a TV, weak graphics, or less motion', /@keyframes gold-twinkle \{[^}]*\}[^@]*/.test(css) && css.includes('html.tv-mode .gold-glint, html.low-gfx .gold-glint { display: none; }') && css.includes('@media (prefers-reduced-motion: reduce) { .gold-glint { display: none; } }'), true);
eq('the selected tab is the same metal', css.includes('.nav-on::before {\n  background-color: var(--gm-2); background-image: var(--gm-brush), var(--gm-face);'), true);
eq('a TV\'s narrow rail still shows the S alone', css.includes('html.tv-mode .tv-full:not(:focus-within) .brand-mark .brand-s { display: inline-block; }'), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
