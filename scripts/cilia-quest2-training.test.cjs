// Cilia Quest 2 Training (tutorial 16), walked through headless (2026-12-06).
// Build:  DATASET=stroeh_mouse_retina node scripts/build-prod.js
// Run:    node scripts/cilia-quest2-training.test.cjs [shots dir]
// The harness is cilia-quest-v2.test.cjs's: the test serves dist/min itself and
// answers every server call here. Nothing reaches production. EM=1 lets the
// public EM pictures load, for screenshots.
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const policy = require('../functions/sheet-policy.js');
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const OUT = process.argv[2] || path.join(require('os').tmpdir(), 'cilia-quest2-training');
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
  await context.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(String(u)) && !(process.env.EM && /storage\.googleapis\.com\/stroeh_sem_mouse_retina/.test(String(u))), r => r.abort());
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
  if (process.env.DEBUG) page.on('console', m => { if (/c2|error/i.test(m.text())) console.log('  console: ' + m.text().slice(0, 300)); });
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
  const title = () => page.evaluate(() => (document.querySelector('.introductionStep .title, .introductionStep h1, .introductionStep h2, .introductionStep h3') || {}).textContent || document.querySelector('.introductionStep').innerText.split('\n')[0]);
  // textContent: the titles are drawn a letter at a time, each in its own span.
  const box = () => page.evaluate(() => (document.querySelector('.introductionStep') || {}).textContent || '');
  const next = async () => { await page.click('.introductionStep button.next'); await page.waitForTimeout(1600); };
  const z = () => page.evaluate(() => Array.from(window.viewer.navigationState.position.value));
  const layerPoints = name => page.evaluate(n => { const m = window.viewer.layerManager.managedLayers.find(x => x.name === n); return m && m.layer && m.layer.localAnnotations ? [...m.layer.localAnnotations].length : -1; }, name);
  try {
    await page.goto(BASE + '#!' + encodeURIComponent(JSON.stringify({ ...labState('1', []), layers: labState('1', []).layers.slice(0, 2) })), { waitUntil: 'load' });
    await enter();
    await pick('Cilia Quest 2').click();
    await page.waitForFunction(() => /G2278/.test((document.querySelector('.nge-aq') || {}).innerText || ''), null, { timeout: 10000 });
    // Its Instructions name its own training.
    await page.click('.nge-aq-info:has-text("Instructions")'); await page.waitForSelector('.nge-qi');
    check('the Instructions point to Cilia Quest 2 Training', /Try Cilia Quest 2 Training/.test(await page.textContent('.nge-qi')));
    // A player who was in 3D only (Ames 2026-12-07: "this needs to open split screen").
    await page.evaluate(() => window.viewer.layout.restoreState('3d'));
    await page.click('.nge-qi a[data-nge-action="tutorial"]');
    await page.waitForSelector('.introductionStep button.next', { timeout: 15000 }); await page.waitForTimeout(1200);
    check('the link starts Cilia Quest 2 Training, not the first one', /computer model has already looked/.test(await box()), (await box()).slice(0, 120));
    await shot('t0-intro');
    await next();
    { const t = await box(); check('it says what a centriole is before any question', [/tiny barrel/, /gray ring/, /two short gray bars/, /closer to the cell.s surface/, /Nothing is attached/].map(r => r.test(t)).every(Boolean), [/tiny barrel/, /gray ring/, /two short gray bars/, /closer to the cell.s surface/, /Nothing is attached/].map(r => r.test(t)).join() + t.slice(-300)); }
    await page.click('.introductionStep [data-nge-c2-diff]'); await page.waitForTimeout(700);
    check('See them on real EM opens the quest’s own What’s the difference? card', await page.locator('.nge-cd').count() === 1);
    await shot('t1-what');
    await page.click('.nge-cd-x'); await page.waitForTimeout(300);
    check('the card closes', await page.locator('.nge-cd').count() === 0);
    await next(); await page.waitForTimeout(3200);
    check('then the lab’s Cilium annotated cell, with all three marked', await layerPoints('Basal body') === 1 && await layerPoints('Daughter centriole') === 1 && await layerPoints('Cilium centerline') === 1 && await layerPoints('Predicted centrioles') === -1);
    check('it opens split screen from 3D only', await page.evaluate(() => JSON.stringify(window.viewer.layout.toJSON())) === '"xy-3d"', await page.evaluate(() => JSON.stringify(window.viewer.layout.toJSON())));
    await page.click('.introductionStep [data-nge-c2-go="shown:daughter"]'); await page.waitForTimeout(1500);
    { const p = await z(); check('a click on Daughter centriole goes to it', Math.abs(p[0] - 17340.5) < 1.1 && Math.abs(p[1] - 26123.5) < 1.1, p); }
    await shot('t2-example');
    await next(); await page.waitForTimeout(1500);
    if (process.env.DEBUG) console.log('  debug: ' + JSON.stringify(await page.evaluate(() => ({ ph: document.querySelectorAll('[data-nge-c2-box]').length, inStep: document.querySelectorAll('.introductionStep [data-nge-c2-box]').length, cc: document.querySelectorAll('.nge-cc').length, html: (document.querySelector('[data-nge-c2-box]') || {}).outerHTML, pos: Array.from(window.viewer.navigationState.position.value) }))));
    const pills = () => page.locator('.introductionStep .nge-cc .nge-cc-pill').evaluateAll(b => b.map(x => x.textContent.trim()));
    const stepNow = () => page.evaluate(() => (document.querySelector('.introductionStep .nge-cc .nge-cc-step.now') || {}).dataset?.step || '');
    check('the practice cell shows the real quest box, with its four answers', JSON.stringify((await pills()).slice(0, 4)) === JSON.stringify(['Basal body', 'Daughter', 'Unsure', 'Not a centriole']) && await layerPoints('Predicted centrioles') === 2 && await layerPoints('Basal body') === 0, await pills());
    check('the box is on C1, with C1, C2 and Cilium in its bar', await stepNow() === '1' && await page.locator('.introductionStep .nge-cc .nge-cc-step').count() === 3, await stepNow());
    { // Pyr flies there and flips through the slices.
      const zs = new Set(); for (let i = 0; i < 40; i++) { zs.add(Math.round((await z())[2] * 2) / 2); await page.waitForTimeout(130); }
      check('Pyr flies to C1 and flips through its slices', zs.size >= 4, [...zs].join(','));
    }
    await page.click('.introductionStep button.next'); await page.waitForTimeout(500);
    check('Next waits for the answers', /real quest box/.test(await box()), (await box()).slice(0, 80));
    await page.locator('.introductionStep .nge-cc .nge-cc-pill', { hasText: 'Basal body' }).click(); await page.waitForTimeout(400);
    check('a wrong answer gets a hint, and the box stays on C1', /Not this one/.test(await box()) && await stepNow() === '1' && await layerPoints('Basal body') === 0, [await stepNow(), await layerPoints('Basal body')]);
    await shot('t3-wrong');
    await page.keyboard.press('2'); await page.waitForTimeout(500);
    check('key 2 answers Daughter: right, its point goes in, and the box moves to C2', /Right!/.test(await box()) && await layerPoints('Daughter centriole') === 1 && await stepNow() === '2', [(await box()).slice(-160), await stepNow()]);
    await page.keyboard.press('1'); await page.waitForTimeout(600);
    check('key 1 answers Basal body: right, and the box moves on to Cilium', await layerPoints('Basal body') === 1 && /Both checked/.test(await box()) && await stepNow() === 'cilium', [await stepNow(), (await box()).slice(-200)]);
    await page.waitForTimeout(900); await shot('t4-both');
    await next(); await page.waitForTimeout(1500);
    check('the lab cell opens: no cilium, tell by the surface', /closer to the cell's surface/.test(await box()) && await layerPoints('Predicted centrioles') === 2 && await layerPoints('Basal body') === 0);
    await page.keyboard.press('3'); await page.waitForTimeout(400);
    check('Unsure is not accepted where the surface tells them apart', /can be told apart/.test(await box()) && await stepNow() === '1');
    await page.keyboard.press('1'); await page.waitForTimeout(400);
    check('Basal body is the lab’s answer for C1', /lab's own answer/.test(await box()));
    await page.keyboard.press('2'); await page.waitForTimeout(500);
    check('Daughter for C2, and No cilium is offered', /Both checked/.test(await box()) && await page.locator('.introductionStep .nge-cc .nge-cc-none').count() === 1);
    await shot('t5-lab');
    await next(); await page.waitForTimeout(1500);
    await page.keyboard.press('2'); await page.waitForTimeout(400);
    check('a guess on the deep pair is not accepted', /When you cannot tell, say so/.test(await box()));
    await page.keyboard.press('3'); await page.waitForTimeout(500);
    await page.keyboard.press('3'); await page.waitForTimeout(500);
    check('Unsure twice is right on the deep pair, and puts no point in', /Both checked/.test(await box()) && await layerPoints('Basal body') === 0 && await layerPoints('Daughter centriole') === 0, (await box()).slice(-160));
    await shot('t6-unsure');
    await next();
    check('the one prediction cell shows one point', await layerPoints('Predicted centrioles') === 1 && /Need help: One centriole missing/.test(await box()) && /Not a centriole/.test(await box()) && await page.locator('.introductionStep .nge-cc').count() === 0);
    await page.waitForTimeout(1200); await shot('t7-one');
    await next();
    check('the last box offers Open Cilia Quest 2 and Not now', (await page.textContent('.introductionStep button.next')).trim() === 'Open Cilia Quest 2' && /Not now/.test(await box()));
    await page.waitForTimeout(1500);
    check('the last box shows the real quest box to try', await page.locator('.introductionStep .nge-cc .nge-cc-step').count() === 3 && await page.locator('.introductionStep .nge-cc .nge-cc-pill').count() >= 4);
    await page.keyboard.press('1'); await page.waitForTimeout(400);
    check('any answer is taken there, with no right or wrong', !/Not this one|Right!/.test(await box()) && await layerPoints('Basal body') === 1);
    await shot('t8-last');
    { const t = await page.evaluate(() => [...document.querySelectorAll('.introductionStep')].map(e => e.innerText).join(' ')); check('no dashes in the words', !/[\u2013\u2014]/.test(t)); }
    await page.click('.introductionStep button.next'); await page.waitForTimeout(2500);
    check('the end opens Cilia Quest 2 in the Quests tab', !await page.locator('.introductionStep').count() && (await page.textContent('.nge-aq-title')) === 'Cilia Quest 2', await page.locator('.nge-aq-title').allTextContents());
    check('nothing went to the lab: no claim, no submit', !calls.some(c => /claim|submit|release/.test(c.action || '')), calls.map(c => c.action));
    check('no page errors', errors.filter(e => !/reading 'size'.*get size/.test(e)).length === 0, errors); // that one is there without this training too (software GL)
  } catch (e) { console.log('CRASH ' + e.message.split('\n')[0]); failures.push('crash'); await shot('crash').catch(() => {}); }
  console.log(`${failures.length} failed. Pictures in ${OUT}`);
  await browser.close(); server.close(); process.exit(failures.length ? 1 : 0);
})();
