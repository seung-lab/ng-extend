// Müller Glia Proofreading (tutorial 16), headless, against the real Retina
// graph (2026-12-14). Uses this machine's CAVE token for READS only (meshes);
// every edit endpoint is blocked. Pyr's own servers are stubbed.
// Build:  node scripts/build-prod.js      Serve dist/min on 3496
// Run:    node scripts/muller-glia-tutorial.test.cjs [shots dir]
const path = require('path'); const fs = require('fs'); const os = require('os');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const BASE = process.env.BASE || 'http://localhost:3496/';
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const OUT = process.argv[2] || path.join(__dirname, 'shots-muller-tutorial');
fs.mkdirSync(OUT, { recursive: true });
const tok = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cloudvolume/secrets/cave-secret.json'), 'utf8')).token;
const results = []; const edits = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const EXPECT = [
  ['Proofreading Müller Glia', null],
  ['Neuron or glia?', ['720575940558181684', '720575940564483684']],
  ['Not every glia is a Müller cell', ['720575940555351127', '720575940575437636']],
  ['1. Top to bottom', ['720575940558181684']],
  ['2. Branches all the way down', ['720575940558181684']],
  ['3. Only one stalk', ['720575940555351127', '720575940560799910']],
  ['4. No carpet underneath', ['720575940566778269']],
  ["The AI's mistakes: neurons", null],
  ["The AI's mistakes: other Müller cells", ['720575940542676088']],
  ['Faint borders', ['720575940555351127', '720575940560799910']],
  ['Splitting two Müller cells', ['720575940542676088']],
  ['Bag it and tag it', null],
];
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await context.addInitScript((tok) => {
    const apps = []; for (const h of ['https://global.daf-apis.com', 'https://minnie.microns-daf.com']) apps.push(h, h + '/', h + '/segmentation', h + '/segmentation/', h + '/meshing', h + '/meshing/');
    localStorage.setItem('auth_token_v2_https://global.daf-apis.com/sticky_auth', JSON.stringify({ tokenType: 'Bearer', accessToken: tok, url: 'https://global.daf-apis.com/sticky_auth', appUrls: apps }));
    for (const k of ['nge-cilia-training-autoplayed', 'nge-cilia-quest-intro-seen', 'pyr-intro-seen']) localStorage.setItem(k, '1');
  }, tok);
  await context.route(/cloudfunctions\.net|run\.app|supabase\.co|brain-wire-test\.org/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await context.route(/\/(split|merge|undo|redo)\?|\/graph\/(merge|split)\?/, r => { edits.push(r.request().url()); return r.abort(); });
  const page = await context.newPage();
  page.on('console', m => { if (/muller|tour|tutorial/i.test(m.text()) && m.type() !== 'log') console.log('  [page]', m.text().slice(0, 160)); });
  page.on('pageerror', e => console.log('  [pageerror]', String(e).slice(0, 200)));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.viewer, null, { timeout: 90000 });
  await wait(15000);
  const shot = n => page.screenshot({ path: path.join(OUT, n + '.png') });
  const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.introductionStep')].pop(); return b ? { text: b.textContent.replace(/\s+/g, ' ').slice(0, 400), html: b.innerHTML.length } : null; });
  const next = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('.introductionStep button.next')].pop(); b && b.click(); }); await wait(1500); };
  const shown = () => page.evaluate(() => { const l = window.viewer.layerManager.managedLayers.find(x => x.layer?.constructor?.type === 'segmentation'); return l ? [...l.layer.displayState.segmentationGroupState.value.visibleSegments].map(String).sort() : []; });
  // The menu entry is there.
  check('menu lists the tutorial', await page.evaluate(() => { const h = document.querySelector('#hamburger'); const root = h?.shadowRoot || document; return /Müller Glia Proofreading/.test((root.textContent || '') + (document.body.textContent || '')); }));
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:tutorial-start', { detail: { id: 16 } })));
  await wait(4000);
  for (let i = 0; i < EXPECT.length; i++) {
    const [title, ids] = EXPECT[i];
    if (i > 0) { await next(); await wait(ids ? 25000 : 4000); }
    const b = await box();
    check(`step ${i}: ${title}`, (b?.text || '').includes(title), (b?.text || '').slice(0, 90));
    if (/[—–]/.test(b?.text || '')) check(`step ${i} has no dashes`, false);
    if (ids) { const s = await shown(); check(`step ${i} shows its cells`, JSON.stringify(s) === JSON.stringify([...ids].sort()), s.join(' ')); }
    await shot(`${String(i).padStart(2, '0')}`);
    // A card's "before" button.
    const more = await page.evaluate(() => { const b = document.querySelector('.introductionStep [data-tour-more-muller-glia]'); if (!b) return null; b.click(); return b.textContent; });
    if (more) { await wait(25000); check(`step ${i} button adds the old version`, (await shown()).length > (ids?.length || 0), (await shown()).join(' ')); await shot(`${String(i).padStart(2, '0')}b`); await page.evaluate(() => document.querySelector('.introductionStep [data-tour-more-muller-glia]')?.click()); await wait(3000); }
  }
  await next(); await wait(2000);
  check('no edits left the browser', edits.length === 0, edits.join(' '));
  await browser.close();
  const bad = results.filter(r => !r.ok).length;
  console.log(`${results.length - bad}/${results.length} passed`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
