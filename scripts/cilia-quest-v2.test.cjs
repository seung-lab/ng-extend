// Cilia Quest 2, played headless (2026-12-01): the picker, claim, the model's
// points checked, the confirmed point put in and moved, Swap, Submit.
// Build:  DATASET=stroeh_mouse_retina node scripts/build-prod.js
// Run:    node scripts/cilia-quest-v2.test.cjs [shots dir]
// The test serves dist/min itself. The quest gateway is the server's own rules
// (functions/sheet-policy.js) over a sheet kept here in memory; every other
// server call is answered here too. Nothing reaches production.
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const policy = require('../functions/sheet-policy.js');
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const OUT = process.argv[2] || path.join(require('os').tmpdir(), 'cilia-quest-v2');
fs.mkdirSync(OUT, { recursive: true });
const DIST = path.join(__dirname, '..', 'dist', 'min');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const server = http.createServer((q, s) => {
  const f = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(DIST) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
});
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const failures = [];
const check = (what, ok, got) => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok ? '' : ' : ' + JSON.stringify(got))); if (!ok) failures.push(what); };

// ── The sheet, in memory, with the lab's own header ─────────────────────────
const H = ['Index', 'Soma Coords', 'Latest SegID', 'SegID used', 'Cell Class', 'Cell Class (machine)', 'Confidence Cell Class \n(machine)', 'Cell Type', 'Cell Type \n(machine)', 'Confidence Cell Type \n(machine)', 'Machine soma \nlocation', 'Neuroglancer predictions link', 'Centriole 1', 'Score 1', 'Centriole 2', 'Score 2', 'Distance 1-2 (nm)', 'Flag', 'Search radius (um)', 'Model', 'Centriole 1 correct', 'Centriole 2 correct', 'Centriole 1 is...', 'Centriole 2 is...', 'Cilium status', 'Cilium split or \nmerged?', 'Annotated link', 'Notes', 'Checked by', 'Date', 'Basal body coords', 'Daughter centriole coords'];
const START = id => 'https://spelunker.cave-explorer.org/#!middleauth+https://global.daf-apis.com/nglstate/api/v1/' + id;
const line = v => H.map(h => v[h] || '');
const C1 = '23867, 20922, 856', C2 = '23948, 20973, 866';
const sheet = [H,
  line({ Index: 'H1745', 'Soma Coords': '23889, 20875, 834', 'Latest SegID': '720575940559865187', 'SegID used': '720575940559865187', 'Cell Class': 'AC', 'Cell Type': 'ON SAC', 'Neuroglancer predictions link': START(111), 'Centriole 1': C1, 'Centriole 2': C2, Flag: 'weak second prediction',
    // As the lab's Main tab comes: "unsure" in every row before anyone has answered (toknow, report 693).
    'Centriole 1 correct': 'unsure', 'Centriole 2 correct': 'unsure' }),
  line({ Index: 'G2845', 'Soma Coords': '40696, 48273, 1574', 'Latest SegID': '720575940576206013', 'SegID used': '720575940576206013', 'Cell Class': 'AC', 'Cell Type': 'vGlut3', 'Neuroglancer predictions link': START(222), 'Centriole 1': '40672, 48126, 1500', Flag: '1 prediction(s)' }),
  line({ Index: 'G2278', 'Soma Coords': '23008, 25347, 916', 'Latest SegID': '720575940567848956', 'SegID used': '720575940567848956', 'Cell Class': 'AC', 'Cell Type': 'Wide-field', 'Neuroglancer predictions link': START(333), Flag: '0 prediction(s)' }),
];
const cell = (index, h) => sheet.find(r => r[0] === index)[H.indexOf(h)];
const quest = policy.QUESTS.retina_cilia_v2, me = { id: 'u', display_name: 'Test R. Player', username: 'testplayer' };
const V1 = [{ index: 'A5', segmentId: '720575940559865187', soma: '1, 2, 3', cellClass: 'AC', cellType: 'OFF SAC', startLink: START(111), status: '', splitMerged: '', link: '', annotator: '', date: '', notes: '' }];
const calls = [];
function gateway(input) {
  calls.push(input);
  try {
    policy.questFor(input);
    if (input.quest === 'retina_cilia') return input.action === 'quest_list' ? [200, { ok: true, you: me.display_name, ...policy.questListFor(V1, me) }] : [400, { error: 'not in this test' }];
    if (input.action === 'quest_list') return [200, { ok: true, you: me.display_name, ...policy.questListFor(policy.questRows(sheet, quest), me) }];
    // The page is on http here; the real site's link is https.
    if (input.link) input.link = input.link.replace(/^http:\/\/localhost:\d+/, 'https://pyr.test');
    const plan = policy.planQuestUpdate(sheet, 't', quest, input, me, '12/1/2026');
    for (const w of [...plan.data, ...plan.userEnteredData]) {
      const [, L, n] = /!([A-Z]+)(\d+)$/.exec(w.range);
      sheet[n - 1][[...L].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1] = w.values[0][0];
    }
    return [200, { ok: true }];
  } catch (e) { console.log('  gateway: ' + e.message); return [e.status || 500, { error: e.message }]; }
}
const SEG = { url: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina', subsources: { default: true, mesh: true, graph: true }, enableDefaultSubsources: true };
const ann = (name, annotations, color) => ({ type: 'annotation', source: { url: 'local://annotations', transform: { outputDimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] } } }, tab: 'annotations', annotations, annotationColor: color, name });
const at = v => v.split(', ').map(n => +n + 0.5);
const labState = (seg, pts) => ({ dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] }, position: pts[0] ? at(pts[0]) : [23008, 25347, 916], layout: 'xy-3d', layers: [
  { type: 'image', source: 'precomputed://gs://stroeh_sem_mouse_retina/image/v2', name: 'img' },
  { type: 'segmentation', source: SEG, name: 'stroeh_mouse_retina', segments: [seg] },
  ann('Predicted centrioles', pts.map((p, i) => ({ type: 'point', id: '', point: at(p), description: `${i + 1} (score 0.5)` })), '#f5c211'),
  ann('Cilium centerline', [], '#33d17a'), ann('Daugther centriole', [], '#e01b24'), ann('Basal body', [], '#ffff00'),
], selectedLayer: { layer: 'Cilium centerline', visible: true } });
const STATES = { 111: labState('720575940559865187', [C1, C2]), 222: labState('720575940576206013', ['40672, 48126, 1500']), 333: labState('720575940567848956', []) };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await context.addInitScript(() => {
    const apps = [];
    for (const host of ['https://global.daf-apis.com', 'https://global.brain-wire-test.org', 'https://minnie.microns-daf.com']) apps.push(host, host + '/', host + '/nglstate', host + '/nglstate/', host + '/nglstate/api/v1', host + '/segmentation', host + '/segmentation/');
    const token = { tokenType: 'Bearer', accessToken: 'test-token', url: 'https://global.daf-apis.com/sticky_auth', appUrls: apps };
    for (const u of ['https://global.daf-apis.com/sticky_auth', 'https://global.brain-wire-test.org/sticky_auth']) localStorage.setItem('auth_token_v2_' + u, JSON.stringify(token));
    localStorage.setItem('nge-cilia-training-autoplayed', '1');
    // Nor over a websocket (chat, presence).
    window.WebSocket = class extends EventTarget { constructor() { super(); this.readyState = 3; } send() {} close() {} };
  });
  // Anything not answered below goes nowhere.
  await context.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(String(u)), r => r.abort());
  await context.route(/global\.daf-apis\.com|global\.brain-wire-test\.org/, r => r.fulfill(json({})));
  await context.route(/\/auth_info$/, r => r.fulfill(json({ login_url: 'https://global.daf-apis.com/sticky_auth' })));
  let root = '720575940559865187';
  await context.route(/minnie\.microns-daf\.com\/(segmentation|meshing|info)/, r => r.abort());
  await context.route(/minnie\.microns-daf\.com\/segmentation\/api\/v1\/table\/[^/]+\/node\/\d+\/root/, r => r.fulfill(json({ root_id: root, root })));
  await context.route(/sticky_auth\/api\/v1\/user\/me|\/auth\/api\/v1\/user\/(cache|me)/, r => r.fulfill(json({ id: 1, email: 't@example.org', name: 'Test Player' })));
  const views = {};
  await context.route(/cloudfunctions\.net|run\.app/, r => {
    let input = {}; try { input = r.request().postDataJSON() || {}; } catch (e) {}
    if (/ewSheetSync/.test(r.request().url())) { const [status, body] = gateway(input); return r.fulfill(json(body, status)); }
    const env = (status, body) => r.fulfill(json({ status, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? '' : JSON.stringify(body) }));
    const method = String(input.method || 'GET').toUpperCase(), single = /pgrst\.object/.test(String(input.accept || ''));
    if (input.table === 'user_views') {
      const want = (new URLSearchParams(input.query || '').get('dataset') || '').replace(/^eq\./, '');
      if (method === 'POST') { for (const v of [].concat(input.body)) views[v.dataset] = { ...v, updated_at: new Date().toISOString() }; return env(201); }
      if (method === 'DELETE') { delete views[want]; return env(204); }
      const out = Object.values(views).filter(v => !want || v.dataset === want);
      return env(200, single ? (out[0] || null) : out);
    }
    const rows = input.table === 'users' && method === 'GET' ? [{ id: 'test-user', display_name: 'Test Player', username: 'testplayer', middleauth_email: 't@example.org', total_edits: 0, cells_completed: 0 }] : [];
    return env(200, single ? (rows[0] || null) : rows);
  });
  await context.route(/supabase\.co/, r => r.fulfill(json([])));
  await context.route(/global\.(daf-apis\.com|brain-wire-test\.org)\/nglstate\/api\/v1\/\d+/, r => r.fulfill(json(STATES[r.request().url().split('/').pop()] || { ...labState('1', []), layers: labState('1', []).layers.slice(0, 2) })));
  await context.route(/global\.brain-wire-test\.org\/nglstate\/api\/v1\/post/, r => r.fulfill(json('https://global.brain-wire-test.org/nglstate/api/v1/4242')));

  const page = await context.newPage();
  context.on('page', p => { if (p !== page) p.close().catch(() => {}); });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200) + ' @ ' + String(e.stack || '').split('\n').slice(1, 6).join(' ').replace(/http:\S*\//g, '').slice(0, 400)));
  const identity = () => page.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia, login = pinia._s.get('login'), pb = pinia._s.get('proofreadingBackend');
    if (login && Array.isArray(login.sessions) && !login.sessions.length) login.sessions.push({ name: 'Test Player', email: 't@example.org', hostname: 'test' });
    Object.assign(pb, { userId: 'test-user', userName: 'Test Player', username: 'testplayer', userEmail: 't@example.org' });
    if (!document.getElementById('th')) { const st = document.createElement('style'); st.id = 'th'; st.textContent = '.nge-login-blocker, .nge-login-modal, .nge-mw-blocker { display: none !important; }'; document.head.appendChild(st); }
  });
  const enter = async () => {
    await page.waitForFunction(() => { const a = document.querySelector('#app'); return !!(a && a.__vue_app__ && window.viewer); }, null, { timeout: 90000 });
    await identity(); await page.waitForTimeout(3500); await identity(); await page.waitForTimeout(300);
    await page.waitForTimeout(1500);
    if (!await page.$('.nge-cl-panel')) await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'L', code: 'KeyL', shiftKey: true, bubbles: true })));
    await page.waitForTimeout(800);
    if (!await page.$('.nge-cl-panel')) await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /cell library/i.test((x.title || '') + (x.getAttribute('aria-label') || ''))); if (b) b.click(); });
    await page.waitForSelector('.nge-cl-panel', { timeout: 10000 });
    await page.waitForTimeout(600);
    if (!await page.$('.nge-aq')) await page.click('.nge-cl-quests-tab');
    await page.waitForSelector('.nge-cl-questpick', { timeout: 10000 });
  };
  const pick = t => page.locator('.nge-cl-questpick button', { hasText: t }).first();
  const shot = async name => page.screenshot({ path: path.join(OUT, name + '.png') });
  const marks = () => page.evaluate(() => Object.fromEntries(window.viewer.layerManager.managedLayers.filter(m => m.layer && m.layer.localAnnotations).map(m => [m.name, [...m.layer.localAnnotations].map(a => ({ id: a.id, p: Array.from(a.point || []) }))])));
  const color = name => page.evaluate(n => { const c = window.viewer.layerManager.managedLayers.find(m => m.name === n).layer.annotationDisplayState.color.value; return Array.from(c).map(v => Math.round(v * 255)); }, name);
  const one = n => page.locator(`.nge-cc-one[data-centriole="${n}"]`).first();
  // One step shows at a time: a step's mark in the top bar brings its row back.
  const say = async (n, t) => { if (!await one(n).count() && await page.locator(`.nge-cc-step[data-step="${n}"]`).count()) { await page.click(`.nge-cc-step[data-step="${n}"]`); await page.waitForTimeout(200); } await one(n).locator('.nge-cc-pill', { hasText: new RegExp('^' + t + '$') }).first().click(); await page.waitForTimeout(250); };
  const row = t => page.locator('.nge-aq-row', { has: page.locator('.nge-aq-sheetname', { hasText: `(${t})` }) }).first();
  const take = async (t, n) => {
    await row(t).locator('button', { hasText: /^Claim$/ }).click();
    await page.waitForSelector('.nge-cc', { timeout: 20000 });
    await page.waitForFunction(k => { const m = window.viewer.layerManager.managedLayers.find(x => x.name === 'Predicted centrioles'); return m && m.layer && m.layer.localAnnotations && [...m.layer.localAnnotations].length === k; }, n, { timeout: 20000 });
    await page.waitForTimeout(3000);
  };
  try {
    await page.goto(BASE + '#!' + encodeURIComponent(JSON.stringify({ ...labState('1', []), layers: labState('1', []).layers.slice(0, 2) })), { waitUntil: 'load' });
    await enter();
    check('both quests are offered', await page.locator('.nge-cl-questpick button').count() === 2);
    // Cilia Quest 2 leads since 2026-12-14 (Ames: every screen that shows a Cilia Quest leads with Quest 2).
    check('Cilia Quest 2 shows first', (await page.textContent('.nge-aq-title')) === 'Cilia Quest 2');
    // Quest 1 is retired (Ames 2026-12-18): its tab says so, lists nothing to claim, points to Quest 2.
    check('Quest 2 is the first button, Quest 1 says Retired', /^Cilia Quest 2/.test(await page.locator('.nge-cl-questpick button').nth(0).innerText()) && /Cilia Quest 1\s*Retired/i.test(await page.locator('.nge-cl-questpick button').nth(1).innerText()));
    await pick('Cilia Quest 1').click(); await page.waitForTimeout(1500);
    check('Quest 1 says it is retired, and offers nothing to claim', /Cilia Quest 1 is retired/.test(await page.locator('[data-nge-retired]').innerText().catch(() => '')) && await page.locator('.nge-aq button', { hasText: /^Claim/ }).count() === 0);
    await shot('1r-retired');
    await page.locator('[data-nge-retired] button', { hasText: 'Go to Cilia Quest 2' }).click(); await page.waitForTimeout(600);
    await page.waitForFunction(() => /G2278/.test((document.querySelector('.nge-aq') || {}).innerText || ''), null, { timeout: 10000 });
    check('the second quest lists its cells under its own name', (await page.textContent('.nge-aq-title')) === 'Cilia Quest 2');
    await shot('1-list');
    check('the tab says the first 10 quests are sent for expert review', await page.locator('[data-nge-first-ten]').first().innerText().then(t => /first 10 quests are sent for expert review/.test(t) && /only your first 10 are reviewed/.test(t)).catch(() => false));
    await page.click('.nge-aq-info:has-text("Instructions")'); await page.waitForSelector('.nge-qi');
    check('the Instructions are this quest\'s own', /How to do a Cilia Quest 2/i.test(await page.textContent('.nge-qi')) && /Predicted centrioles/.test(await page.textContent('.nge-qi')));
    {
      // Ames 2026-12-06: Start Playing, not Claim; no dead guide link; a link to the demo of the two centrioles; the quest's own picture.
      const qi = await page.textContent('.nge-qi');
      check('the Instructions say Start Playing, with no guide link', /Press Start Playing/.test(qi) && !/this guide/.test(qi) && !await page.locator('.nge-qi a[href*="sharepoint"]').count(), qi.slice(0, 200));
      check('the picture is the one made for Cilia Quest 2', /cilia-quest2-annotated/.test(await page.getAttribute('.nge-qi img', 'src') || ''), await page.getAttribute('.nge-qi img', 'src'));
      await page.waitForTimeout(900); await shot('1b-help');
      {
        // Ames 2026-12-06: shorter, and a scroll bar when the words run past the box.
        check('the Instructions are six steps', await page.locator('.nge-qi-steps li').count() === 6, await page.locator('.nge-qi-steps li').count());
        const vp = page.viewportSize();
        await page.setViewportSize({ width: 1366, height: 600 }); await page.waitForTimeout(300);
        const sc = await page.evaluate(() => { const e = document.querySelector('.nge-qi-scroll'); const c = getComputedStyle(e); e.scrollTop = 99999; const li = [...e.querySelectorAll('.nge-qi-steps li')].pop().getBoundingClientRect(); const b = e.getBoundingClientRect(); return { oy: c.overflowY, color: c.scrollbarColor, over: e.scrollHeight > e.clientHeight, lastSeen: li.bottom <= b.bottom + 1 }; });
        check('on a short screen they scroll to the last step, with a bar to see', sc.oy === 'auto' && sc.over && sc.lastSeen && !/transparent/.test(sc.color), sc);
        await shot('1b-help-short');
        await page.setViewportSize(vp); await page.waitForTimeout(300);
      }
      await page.click('.nge-qi a[data-nge-action="difference"]'); await page.waitForSelector('.nge-cd');
      check('See both on a real example opens the demo, one box at a time', !await page.locator('.nge-qi').count());
      await page.waitForTimeout(700); await shot('1c-demo');
      await page.keyboard.press('Escape'); await page.waitForSelector('.nge-qi');
      check('and closing it brings the Instructions back', !await page.locator('.nge-cd').count());
    }
    await page.click('.nge-qi-close');
    await take('H1745', 2);
    check('a claim writes only Checked by', cell('H1745', 'Checked by') === 'Test R. Player' && !cell('H1745', 'Cilium status'));
    check('the claim named the row by index and soma', calls.some(c => c.action === 'quest_claim' && c.index === 'H1745' && c.soma === '23889, 20875, 834'));
    check('the lab layer "Daugther centriole" is renamed Daughter centriole (report 689)', await page.evaluate(() => { const n = window.viewer.layerManager.managedLayers.map(l => l.name); return n.includes('Daughter centriole') && !n.some(x => /daugther/i.test(x)); }));
    check('the predictions are light blue, the daughter layer red', JSON.stringify([await color('Predicted centrioles'), await color('Daughter centriole')]) === '[[126,202,255],[224,96,96]]', [await color('Predicted centrioles'), await color('Daughter centriole')]);
    check('one centriole at a time: the first, alone', await page.locator('.nge-cc-one').count() === 1 && !await page.locator('.nge-cc-cil').count());
    await shot('2-check');
    await page.click('.nge-cc-diff'); await page.waitForSelector('.nge-cd');
    for (const [w, h] of [[1920, 969], [1366, 600], [390, 780], [1400, 900]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
      const b = await page.locator('.nge-cd').boundingBox();
      check(`What's the difference fits ${w}x${h}`, b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h, b);
      await shot('2d-' + w);
    }
    for (const n of ['Basal body', 'Daughter centriole', 'Cilium']) {
      await page.locator('.nge-cd-part', { hasText: new RegExp('^' + n) }).click(); await page.waitForTimeout(150);
      check(`${n}: its slice, ringed`, (await page.textContent('.nge-cd-tag')) === n && await page.locator('.nge-cd-ring').count() === 1);
      await page.locator('.nge-cd').screenshot({ path: path.join(OUT, '2e-' + n.replace(' ', '-') + '.png') });
    }
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    check('Escape closes it', !await page.locator('.nge-cd').count());
    await page.click('.nge-cc-fold');
    check('the box folds from its title', !await page.locator('.nge-cc-one').count() && await page.locator('.nge-cc-step').count() === 3 && !await page.locator('.nge-cc-step.done').count());
    await page.click('.nge-cc-fold');
    await page.evaluate(() => { window.viewer.navigationState.position.value = Float32Array.from([100.5, 100.5, 100.5]); });
    await one(1).locator('.nge-cc-jump').click();
    check('Jump goes to the prediction', JSON.stringify(await page.evaluate(() => Array.from(window.viewer.navigationState.position.value))) === '[23867.5,20922.5,856.5]');
    {
      // Report 703 (tiikerikani): the hop flips through the slices, with autopilot on.
      const zs = new Set();
      for (let k = 0; k < 14; k++) { await page.waitForTimeout(120); zs.add(await page.evaluate(() => window.viewer.navigationState.position.value[2])); }
      check('Jump flips through the slices around it (report 703)', zs.size >= 4, [...zs].join(','));
      const step = page.locator('.nge-cc-step[data-step="1"]');
      await page.evaluate(() => { window.viewer.navigationState.position.value = Float32Array.from([100.5, 100.5, 100.5]); });
      await step.click();
      const zs2 = new Set();
      for (let k = 0; k < 14; k++) { await page.waitForTimeout(120); zs2.add(await page.evaluate(() => window.viewer.navigationState.position.value[2])); }
      check('a click on the C1 mark hops and flips too', zs2.size >= 4, [...zs2].join(','));
    }
    check('four choices for each, in one step', JSON.stringify(await one(1).locator('.nge-cc-pill').allTextContents()) === JSON.stringify(['Basal body', 'Daughter', 'Unspecified Centriole', 'Not a centriole']));
    check('the run: autopilot and sound switches, and the keys shown on the centriole in hand', await page.locator('.nge-cc-switch').count() === 2 && await one(1).evaluate(e => e.classList.contains('nge-cc-one--now')));
    // No 1 to 4 keys since 2026-12-14 (report 760): a click answers.
    await one(1).locator('.nge-cc-pill', { hasText: /^Basal body$/ }).click(); await page.waitForTimeout(250);
    check('a click answers the centriole in hand', await page.locator('.nge-cc-step[data-step="1"].done .nge-cc-dot--gold').count() === 1 && !await one(1).count() && await one(2).evaluate(e => e.classList.contains('nge-cc-one--now')) && /not sure/.test(await page.textContent('.nge-cc')));
    await page.waitForTimeout(1300);
    const flew = await page.evaluate(() => Array.from(window.viewer.navigationState.position.value));
    check('then Pyr flies to the next one', flew[0] === 23948.5 && flew[1] === 20973.5 && Math.abs(flew[2] - 866.5) <= 4, flew);
    await shot('3a-run');
    let m = await marks();
    check('Basal body: the point is in that layer', JSON.stringify(m['Basal body']) === JSON.stringify([{ id: 'pyr-centriole-1', p: at(C1) }]), m);
    await say(2, 'Basal body'); m = await marks();
    check('two basal bodies: the other one switches', m['Basal body'][0].id === 'pyr-centriole-2' && m['Daughter centriole'][0].id === 'pyr-centriole-1' && !/Only one/.test(await page.textContent('.nge-cc')), m);
    await shot('3b-switch');
    await say(2, 'Daughter'); m = await marks();
    check('the choice moves the point', m['Basal body'].length === 1 && m['Basal body'][0].id === 'pyr-centriole-1' && m['Daughter centriole'].length === 1 && m['Daughter centriole'][0].id === 'pyr-centriole-2', m);
    check('the model\'s own layer is untouched', m['Predicted centrioles'].length === 2);
    // Unspecified centriole (Celia, report 769): an orange dot, and the point in an orange layer of its own.
    await say(2, 'Unspecified Centriole'); await page.waitForTimeout(900); m = await marks();
    check('Unspecified centriole: the point goes to its own orange layer, with an orange dot', JSON.stringify(m['Unspecified centriole']) === JSON.stringify([{ id: 'pyr-centriole-2', p: at(C2) }]) && m['Daughter centriole'].length === 0
      && await page.locator('.nge-cc-step[data-step="2"] .nge-cc-dot--orange').count() === 1
      && await page.evaluate(() => { const l = window.viewer.layerManager.managedLayers.find(x => x.name === 'Unspecified centriole'); const c = l && l.layer.annotationDisplayState.color.value; return !!c && c[0] > 0.9 && c[2] < 0.4; }), m);
    await shot('3u-unspecified');
    await say(2, 'Daughter'); m = await marks();
    check('and back to Daughter: the point leaves the orange layer', m['Unspecified centriole'].length === 0 && m['Daughter centriole'].length === 1, m);
    // The cilium, measured as it is there: 100 voxels along x at 16 nm is 1.6 µm.
    check('both answered: both marked done in the top bar, and only the cilium shows', await page.locator('.nge-cc-step.done').count() === 2 && !await page.locator('.nge-cc-one').count() && await page.locator('.nge-cc-step--cil.now').count() === 1);
    check('both answered: the cilium is next', await page.locator('.nge-cc-cil--now').count() === 1 && /Hold Ctrl and click along it/.test(await page.textContent('.nge-cc-cil')));
    // No cilium (Ames 2026-12-02): the Submit form opens with the lab's status; off again clears it.
    await page.click('.nge-cc-none');
    await page.waitForSelector('.nge-aq-form select', { timeout: 5000 }).catch(() => {});
    check('No cilium opens Submit with its status', await page.locator('.nge-aq-form select').inputValue().catch(() => '?') === 'No cilium (BB & DC clear)' && /Choose its status below/.test(await page.textContent('.nge-cc-cil')), await page.locator('.nge-aq-form select').inputValue().catch(() => '?'));
    await page.click('.nge-cc-none');
    check('No cilium off again clears the status', await page.locator('.nge-aq-form select').inputValue().catch(() => '?') === '');
    check('Autopilot says what it is', /Autopilot on/.test(await page.textContent('.nge-cc-auto')) && /flies you to each centriole/.test(await page.getAttribute('.nge-cc-auto', 'title')));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('nge-game-quiet', { detail: true })));
    check('the game muted: the quest sound shows off', await page.locator('.nge-cc-switch[aria-label="Sound"]').getAttribute('aria-pressed') === 'false' && /game is muted/.test(await page.locator('.nge-cc-switch[aria-label="Sound"]').getAttribute('title')));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('nge-game-quiet', { detail: false })));
    await page.evaluate(() => { const s = window.viewer.layerManager.managedLayers.find(x => /centerline/i.test(x.name)).layer.localAnnotations; s.add({ type: 4, id: 'test-cilium', points: [Float32Array.from([23867, 20922, 856]), Float32Array.from([23917, 20922, 856]), Float32Array.from([23967, 20922, 856])], relatedSegments: [], properties: (s.properties.value || s.properties || []).map(p => p.default) }, true).dispose(); });
    await page.waitForSelector('.nge-cc-len', { timeout: 5000 }).catch(() => {});
    check('the cilium row gives its length', /1\.6 µm/.test(await page.textContent('.nge-cc-cil')) && /Traced\. Submit/.test(await page.textContent('.nge-cc-cil')), await page.textContent('.nge-cc-cil'));
    check('traced: Submit opens with Cilium annotated', await page.locator('.nge-aq-form select').first().inputValue().catch(() => '?') === 'Cilium annotated');
    await shot('3c-cilium');
    await page.locator('.nge-aq-form-actions .nge-aq-btn').first().click();
    await page.evaluate(() => { const s = window.viewer.layerManager.managedLayers.find(x => /centerline/i.test(x.name)).layer.localAnnotations; const r = s.getReference('test-cilium'); try { s.delete(r); } finally { r.dispose(); } });
    await page.waitForTimeout(1500);
    check('no Swap here: the answers say which is which', !await page.locator('.nge-aq-btn--swap').count());
    await say(2, 'Not a centriole'); m = await marks();
    check('Not a centriole takes the point out again', m['Daughter centriole'].length === 0 && m['Basal body'].length === 1, m);
    check('and says to mark the right one', /Centriole 2: mark the right one in its layer/.test(await page.textContent('.nge-cc')));
    await page.evaluate(() => { const s = window.viewer.layerManager.managedLayers.find(x => x.name === 'Daughter centriole').layer.localAnnotations; s.add({ type: 0, id: 'mine', point: Float32Array.from([23950.2, 20970.7, 860.5]), relatedSegments: [], properties: (s.properties.value || s.properties || []).map(p => p.default) }, true).dispose(); });
    // The slim bar: the arrow stays by the row, clear of the box.
    await page.evaluate(() => { const b = [...document.querySelectorAll('.nge-cl-panel .nge-cl-caret, .nge-cl-panel button')].find(x => /slim|collapse|fold|just (this|your) cell/i.test((x.title || '') + (x.getAttribute('aria-label') || '')) && !x.closest('.nge-cc')); if (b) b.click(); });
    await page.waitForTimeout(700);
    if (await page.locator('.nge-aq--slim').count()) {
      const arrow = await page.locator('.nge-cl-slim-expand').boundingBox(), box = await page.locator('.nge-cc').first().boundingBox();
      check('slim: the arrow is above the check box', !!arrow && !!box && arrow.y + arrow.height <= box.y + 1, { arrow, box });
      await shot('3s-slim');
      const rowBox = await page.locator('.nge-aq--slim .nge-aq-row--mine').first().boundingBox();
      const drag = async () => { const bb = await page.locator('.nge-aq--slim .nge-aq-row--mine').first().boundingBox(); await page.mouse.move(bb.x + 60, bb.y + bb.height / 2 + 12); await page.mouse.down(); await page.mouse.move(bb.x + 240, bb.y + 60, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(400); };
      await page.locator('.nge-aq--slim .nge-aq-btn--submit').first().click(); await page.waitForTimeout(400);
      check('nothing red before the player is done', !await page.locator('.nge-aq-form-todo').count());
      const fb = await page.locator('.nge-aq-form').first().boundingBox();
      check('slim: the Submit form is short (Split and Merged each on a line, Celia report 769)', !!fb && fb.height < 175, fb);
      await shot('4b-slim-form');
      await page.locator('.nge-aq-form select').first().selectOption('Need help');
      await drag();
      const moved = await page.locator('.nge-aq--slim .nge-aq-row--mine').first().boundingBox();
      check('dragging the bar moves it and leaves the form open, status kept', Math.abs(moved.x - rowBox.x) > 20 && await page.locator('.nge-aq-form').count() === 1 && await page.locator('.nge-aq-form select').first().inputValue() === 'Need help', { moved, rowBox });
      await page.locator('.nge-aq-form button', { hasText: 'Not now' }).click();
      await drag();
      check('folded, dragging does not open it', !await page.locator('.nge-aq-form').count());
      await page.locator('.nge-aq--slim .nge-aq-btn--submit').first().click(); await page.waitForTimeout(300);
      check('opened again, the status is still chosen', await page.locator('.nge-aq-form select').first().inputValue() === 'Need help');
      await page.locator('.nge-aq-form button', { hasText: 'Not now' }).click();
      await page.locator('.nge-cl-slim-expand').click(); await page.waitForTimeout(600);
    } else check('the slim bar opened', false, await page.evaluate(() => [...document.querySelectorAll('.nge-cl-panel button')].slice(0, 12).map(b => b.title)));
    await shot('3-answered');
    await row('H1745').locator('button', { hasText: /^Save now$/ }).click(); await page.waitForTimeout(600);
    check('work is saved under the quest\'s own key', Object.keys(views).includes('quest.retina_cilia_v2.720575940559865187') && !Object.keys(views).includes('quest.retina_cilia.720575940559865187'), Object.keys(views));
    // A reload keeps the answers and the work.
    await page.reload({ waitUntil: 'load' }); await enter(); await page.waitForTimeout(1500);
    check('after a reload the tab opens on the quest in hand', (await page.textContent('.nge-aq-title')) === 'Cilia Quest 2' && await page.locator('.nge-cc-pill.on').count() === 2, await page.locator('.nge-cc-pill.on').count());
    await pick('Cilia Quest 1').click(); await page.waitForTimeout(1200);
    check('the first quest does not take the same cell for its own, nor drop the one in hand', !/Active/.test(await page.textContent('.nge-aq')) && /v2/.test(await page.evaluate(() => localStorage.getItem('nge-quest-active'))));
    await pick('Cilia Quest 2').click(); await page.waitForTimeout(1200);
    await row('H1745').locator('button', { hasText: /^Open$/ }).click(); await page.waitForTimeout(4500); m = await marks();
    check('reopened, the work is as it was, nothing doubled', m['Basal body'].length === 1 && m['Daughter centriole'].length === 1, m);
    // Under the crosshairs: a supervoxel of this cell (the root is answered above).
    await page.evaluate(() => { window.viewer.layerManager.managedLayers.find(l => l.name === 'stroeh_mouse_retina').layer.getValueAt = () => '123456789'; });
    await row('H1745').locator('button', { hasText: /^Submit$/ }).click();
    const form = page.locator('.nge-aq-form').first();
    await form.locator('select').selectOption('Cilium annotated');
    await page.waitForTimeout(1500);
    check('the marks counted leave out the model\'s', /Annotation points: 2/.test(await form.textContent()), (await form.textContent()).slice(0, 600));
    await shot('4-submit'); await form.scrollIntoViewIfNeeded().catch(() => {}); await form.screenshot({ path: path.join(OUT, '4c-form.png') }).catch(() => {}); check('the Submit form has an (i) beside Split and Merged, not a written line', await form.locator('.nge-aq-pill-info').count() === 1 && !/Neither/.test(await form.innerText()) && /detached from the cell/.test(await form.innerText()) && await form.locator('.nge-aq-pill', { hasText: /^(Split|Merged)$/ }).count() === 2);
    await form.locator('.nge-aq-pill-info').click(); await page.waitForSelector('.nge-sm'); await shot('4d-split-merged');
    check('the (i) opens Split or Merged?, with Celia\'s two meanings and the real pictures', /Part or all of the cilium is detached from the cell/.test(await page.innerText('.nge-sm')) && /All of the cilium is attached to the cell/.test(await page.innerText('.nge-sm')) && !/Neither/.test(await page.innerText('.nge-sm')) && await page.locator('.nge-sm-pic').count() === 2);
    for (const [w, h] of [[1920, 969], [1366, 600], [390, 780]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await shot('4d-split-merged-' + w);
      const b = await page.locator('.nge-sm').boundingBox(), x = await page.locator('.nge-sm-x').boundingBox();
      check(`Split or Merged? fits a ${w} by ${h} screen, with its close button in reach`, !!b && !!x && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 0.5 && b.y + b.height <= h + 0.5 && x.y >= 0 && x.y + x.height <= h, b);
    }
    await page.setViewportSize({ width: 1400, height: 900 }); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForSelector('.nge-sm', { state: 'detached' });
    check('Esc closes it and the form is still there', await form.isVisible());
    // With a cilium, Split or Merged must be chosen (Ames 2026-12-14).
    await form.locator('.nge-aq-pill', { hasText: /^Split$/ }).click();
    const send = form.locator('.nge-aq-btn--send');
    await send.click({ timeout: 5000 }).catch(e => console.log('  submit: ' + String(e).slice(0, 120)));
    await page.waitForTimeout(1800);
    await page.waitForTimeout(2500);
    const sent = calls.find(c => c.action === 'quest_submit');
    if (!sent) console.log('  ' + await page.textContent('.nge-aq-error').catch(() => ''));
    check('the submit carries the answers and the player\'s own mark', !!sent && JSON.stringify([sent.checks, sent.basal, sent.daughter]) === JSON.stringify([[{ correct: 'Yes', is: 'The basal body' }, { correct: 'No', is: '' }], '', '23950, 20970, 860']), sent);
    check('the sheet has it all', JSON.stringify(['Centriole 1 correct', 'Centriole 2 correct', 'Centriole 1 is...', 'Centriole 2 is...', 'Cilium status', 'Date', 'Basal body coords', 'Daughter centriole coords'].map(h => cell('H1745', h))) === JSON.stringify(['Yes', 'No', 'The basal body', '', 'Cilium annotated', '12/1/2026', '', '23950, 20970, 860']), sheet[1].slice(20));
    check('the answers are dropped once sent', (await page.evaluate(() => localStorage.getItem('nge-quest-checks-v1'))) === '{}');
    await shot('5-submitted');
    root = '720575940576206013';
    await take('G2845', 1);
    check('one prediction: look for the other', await page.locator('.nge-cc-one').count() === 1 && /found one\. Look for the other/.test(await page.textContent('.nge-cc')));
    await row('G2845').locator('button', { hasText: /^Release$/ }).click(); await page.waitForTimeout(1500);
    check('release takes the name off', cell('G2845', 'Checked by') === '');
    await take('G2278', 0);
    check('no prediction: mark them yourself', await page.locator('.nge-cc-one').count() === 0 && /found none here/.test(await page.textContent('.nge-cc')));
    await shot('6-none');
    for (const [w, h] of [[1920, 969], [1366, 600], [390, 780]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(500);
      const b = await page.locator('.nge-cc').first().boundingBox();
      check(`the check fits ${w}x${h}`, !!b && b.x >= -1 && b.x + b.width <= w + 1, b);
      await shot(`7-${w}`);
    }
    await page.setViewportSize({ width: 1400, height: 900 });
    // Play stays away while a tutorial is on screen: take it off, and play as an admin.
    await page.evaluate(() => {
      document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend').isAdmin = true;
      setInterval(() => document.querySelectorAll('.introductionStep, .nge-intro').forEach(e => e.classList.remove('introductionStep', 'nge-intro')), 100);
    });
    await page.evaluate(() => { const x = document.querySelector('.nge-cl-panel .nge-cl-close, .nge-cl-panel [aria-label="Close"]'); if (x) x.click(); document.dispatchEvent(new CustomEvent('nge:close-cell-library')); });
    // The quest card waited its turn behind the tutorial: now it shows.
    await page.waitForSelector('.nge-qcard', { timeout: 15000 }).catch(() => {});
    const card = await page.evaluate(() => (document.querySelector('.nge-qcard') || {}).innerText || '');
    if (card) { await page.waitForTimeout(700); await page.locator('.nge-qcard').screenshot({ path: path.join(OUT, '5c-card.png') }); }
    check('the card names the quest, with no annotation count', /Cilia Quest 2/i.test(card) && /[A-Z][\w-]+ [A-Z][\w-]+/.test(card) && /Cell type: ON Starburst \(H1745\)/.test(card) && !/annotation/i.test(card), card);
    await page.waitForTimeout(8000);
    await page.evaluate(() => { const b = document.querySelector('.nge-play-btn'); if (b) b.click(); });
    await page.waitForTimeout(1500);
    if (await page.locator('.nge-play-card').count()) {
      for (const [w, h] of [[1400, 900], [1366, 600], [390, 780]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await shot('8-play-' + w); }
      await page.setViewportSize({ width: 1400, height: 900 });
      check('the Cilia Quest card has no Quest 1 choice now', await page.locator('.nge-play-two').count() === 0 && !/Starburst cells/.test(await page.locator('.nge-play-card').textContent()));
      check('and it is Quest 2', /Amacrine cells/.test(await page.locator('.nge-play-card').textContent()) && await page.locator('.nge-play-opt-name', { hasText: 'Glia Quest' }).count() === 1);
      await shot('8-play-two');
    } else console.log('  (the Play box did not open here: no edit access in the test)');
    check('nothing was asked of the first quest but its list', calls.filter(c => c.quest === 'retina_cilia').every(c => c.action === 'quest_list'));
    const txt = await page.evaluate(() => [...document.querySelectorAll('.nge-cc, .nge-aq-head')].map(e => e.innerText).join(' '));
    check('no dashes in the words', !/[\u2013\u2014]/.test(txt));
  } catch (e) { check('the test ran to the end', false, String(e).slice(0, 500)); await shot('failed').catch(() => {}); }
  check('no page errors', errors.filter(e => !/reading 'size'.*get size/.test(e)).length === 0, errors); // that one is there without this quest too (software GL)
  await browser.close(); server.close();
  console.log(`${failures.length} failed. Pictures in ${OUT}`);
  process.exit(failures.length ? 1 : 0);
})();
