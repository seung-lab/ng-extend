// Glia Quest, played headless against the real Retina data (Ames 2026-12-18).
// Build:  node scripts/build-prod.js
// Run:    node scripts/glia-census.test.cjs [shots dir]
// The test serves dist/min itself. Retina's images, segmentation and meshes
// are read for real, with the CAVE sign in on this machine
// (~/.cloudvolume/secrets/cave-secret.json, sent only to the CAVE hosts and
// never printed). Nothing is written anywhere real:
//   - every merge, cut, undo or redo request is refused and counted (must be 0);
//   - the CAVE annotation point a Complete posts is answered here;
//   - the game's server calls (fragments.*) run the real rules from
//     functions/lost-fragments.js over a database kept in memory, and the
//     sheet sync runs over a sheet kept in memory;
//   - Supabase, chat and every other host are answered here or refused.
const path = require('path'), fs = require('fs'), http = require('http'), os = require('os');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const lf = require('../functions/lost-fragments.js');
const { fakeDb } = require('../functions/lost-fragments.fakedb.js');
const { gliaAction, memDb, makeSomaRoots } = require('../functions/muller-glia.js');
const GLIA = require('../functions/glia-dec.json');   // [rank, sheet row, segment ID]
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const OUT = process.argv[2] || path.join(os.tmpdir(), 'glia-census');
fs.mkdirSync(OUT, { recursive: true });
const TOKEN = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cloudvolume/secrets/cave-secret.json'), 'utf8')).token;
const DIST = path.join(__dirname, '..', 'dist', 'min');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg' };
const server = http.createServer((q, s) => {
  const f = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(DIST) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
});
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const failures = [];
const check = (what, ok, got) => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok || got === undefined ? '' : ' : ' + JSON.stringify(got).slice(0, 400))); if (!ok) failures.push(what); };

const FIRST = { id: GLIA[0][2], pt: [37329, 40669, 1674] };   // Final Rank 1
const SECOND = { id: GLIA[1][2], pt: [36916, 41215, 1923] };
const db = fakeDb();
const ME = { id: 'u-test', display_name: 'Test Player' };
const calls = [];
const blocked = { edits: [], other: [] };
const cavePoints = [];
// Stage 2: one of the lab's real fused pairs, and that kind of segment as a player called it in Stage 1.
const LAB = { id: '720575940548399816', a: '40856,35011,2024', b: '39650,34032,421' };
const gdb = memDb({ cells: [{ sheet_index: 'F560', stage: 2, pair_segment: LAB.id, soma_coords: LAB.a }, { sheet_index: 'E758', stage: 2, pair_segment: LAB.id, soma_coords: LAB.b }] });
const realRoots = makeSomaRoots({ caveToken: TOKEN });
let fakeRoots = null;
const gme = { id: '00000000-0000-4000-8000-000000000001' };
/** Every call to the game's server, as sent (without its token). */
const raw = [];

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://localhost:${server.address().port}/`;
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  check('served build is this branch (bundle has Glia Quest)', fs.readFileSync(path.join(DIST, 'main.bundle.js'), 'utf8').includes('Fused? Cut them apart (C)') && html.length > 0);
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  await context.addInitScript((tok) => {
    const apps = [];
    for (const host of ['https://global.daf-apis.com', 'https://minnie.microns-daf.com']) apps.push(host, host + '/', host + '/segmentation', host + '/segmentation/', host + '/meshing', host + '/meshing/', host + '/l2cache', host + '/l2cache/', host + '/nglstate', host + '/nglstate/');
    const token = { tokenType: 'Bearer', accessToken: tok, url: 'https://global.daf-apis.com/sticky_auth', appUrls: apps };
    localStorage.setItem('auth_token_v2_https://global.daf-apis.com/sticky_auth', JSON.stringify(token));
    for (const k of ['nge-cilia-training-autoplayed', 'pyr-intro-seen', 'nge-lf-howto-seen', 'nge-rogue-howto-seen']) localStorage.setItem(k, '1');
    window.WebSocket = class extends EventTarget { constructor() { super(); this.readyState = 3; } send() {} close() {} };
    window.__opened = [];
    window.open = (u) => { window.__opened.push(String(u)); return null; };
  }, TOKEN);

  // Anything not answered below goes nowhere.
  await context.route(u => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(String(u)), r => { blocked.other.push(r.request().method() + ' ' + r.request().url().slice(0, 100)); return r.abort(); });
  // Retina's image and segmentation chunks (public buckets): read for real.
  await context.route(/storage\.googleapis\.com|www\.googleapis\.com\/storage\/|fonts\.(googleapis|gstatic)\.com/, r => r.request().method() === 'GET' ? r.continue() : r.abort());
  // CAVE: reads go through with the sign in; edits are refused and counted.
  await context.route(/minnie\.microns-daf\.com/, r => {
    const q = r.request(), u = q.url();
    if (/\/(merge|split|multicut|undo|redo|rollback)(\?|$|\/)/.test(u)) { blocked.edits.push(q.method() + ' ' + u.slice(0, 120)); return r.abort(); }
    // The cell status point a Complete posts (lightbulb_service postLostFragmentPoint): answered here.
    if (q.method() === 'POST' && /annotation\/api/.test(u)) { cavePoints.push(q.postDataJSON()); return r.fulfill(json([900000 + cavePoints.length])); }
    // Reads: GETs, the graph's read POSTs, and materialize queries (read only).
    if (q.method() === 'GET' || /\/(roots|roots_binary|is_latest_roots|lineage_graph|lineage_graph_multiple|leaves|attributes|root)(\?|$|\/)/.test(u) || /\/materialize\/api\//.test(u)) return r.continue();
    blocked.other.push(q.method() + ' ' + u.slice(0, 120)); return r.abort();
  });
  await context.route(/global\.daf-apis\.com/, r => {
    const q = r.request(), u = q.url();
    // The cell status point a Complete posts (lightbulb_service postLostFragmentPoint): answered here.
    if (q.method() === 'POST' && /annotation\/api/.test(u)) { cavePoints.push(q.postDataJSON()); return r.fulfill(json([900000 + cavePoints.length])); }
    if (/user\/(me|cache)|permissions/.test(u)) return r.fulfill(json({ id: 1, email: 't@example.org', name: 'Test Player', permissions_v2: { 'stroeh-mouse-retina': ['view', 'edit'] } }));
    if (/auth_info$/.test(u)) return r.fulfill(json({ login_url: 'https://global.daf-apis.com/sticky_auth' }));
    if (q.method() === 'GET' && /\/(info|auth)\//.test(u)) return r.continue();
    if (q.method() === 'GET' && /annotation\/api/.test(u)) return r.fulfill(json([]));
    return r.fulfill(json({}));
  });
  // Answered here, never sent: a POST to a table (not an rpc read) would be a write the game tried.
  const supa = [];
  await context.route(/supabase\.co/, r => { const q = r.request(); if (q.method() !== 'GET') supa.push(q.method() + ' ' + q.url().replace(/^https:\/\/[^/]+/, '').slice(0, 90)); return r.fulfill(json([])); });
  await context.route(/docs\.google\.com/, r => r.fulfill({ status: 200, contentType: 'text/csv', body: 'Segment ID\n' }));
  // The game's server: Lost Fragments' real rules over the database in memory.
  await context.route(/cloudfunctions\.net|run\.app/, async r => {
    let input = {}; try { input = r.request().postDataJSON() || {}; } catch (e) {}
    { const { token, ...rest } = input; raw.push(JSON.stringify(rest)); }
    if (input.action && /^fragments\./.test(input.action)) {
      const { action, token, ...args } = input;
      calls.push({ action, args });
      try { const data = await lf.fragmentsAction(action, args.args || args, { sb: db.sb, me: ME, isAdmin: false, caveToken: null }); return r.fulfill(json({ ok: true, data })); }
      catch (e) { return r.fulfill(json({ error: e.message }, e.status || 500)); }
    }
    if (input.action && /^glia\./.test(input.action)) {
      const { action, token, ...args } = input;
      calls.push({ action, args });
      try { return r.fulfill(json({ ok: true, data: await gliaAction(action, args, { db: gdb, me: gme, isAdmin: true, somaRoots: (p, since) => fakeRoots ? fakeRoots(p, since) : realRoots(p, since) }) })); }
      catch (e) { return r.fulfill(json({ error: e.message }, e.status || 500)); }
    }
    const method = String(input.method || 'GET').toUpperCase(), single = /pgrst\.object/.test(String(input.accept || ''));
    if (method !== 'GET' && input.table) calls.push({ action: 'gateway ' + method + ' ' + input.table, args: input.body });
    const rows = input.table === 'users' && method === 'GET' ? [{ id: 'test-user', display_name: 'Test Player', username: 'testplayer', middleauth_email: 't@example.org' }] : [];
    return r.fulfill(json({ status: 200, ok: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(single ? (rows[0] || null) : rows), data: { invited: true } }));
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  const shot = name => page.screenshot({ path: path.join(OUT, name + '.png') });
  const identity = () => page.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia, login = pinia._s.get('login'), pb = pinia._s.get('proofreadingBackend');
    if (login && Array.isArray(login.sessions) && !login.sessions.length) login.sessions.push({ name: 'Test Player', email: 't@example.org', hostname: 'test' });
    Object.assign(pb, { userId: 'test-user', userName: 'Test Player', username: 'testplayer', userEmail: 't@example.org' });
    if (!document.getElementById('th')) { const st = document.createElement('style'); st.id = 'th'; st.textContent = '.nge-login-blocker, .nge-login-modal, .nge-mw-blocker, .nge-tut-loading, .nge-stt-dock, aside.nge-stt, .introductionStep { display: none !important; }'; document.head.appendChild(st); }
  });
  try {
    const state = { dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] }, position: FIRST.pt, layout: 'xy-3d', crossSectionScale: 1, projectionScale: 4000, layers: [
      { type: 'image', source: 'precomputed://gs://stroeh_sem_mouse_retina/image/v2', name: 'img' },
      { type: 'segmentation', source: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina', name: 'stroeh_mouse_retina' }] };
    await page.goto(BASE + '#!' + encodeURIComponent(JSON.stringify(state)), { waitUntil: 'load' });
    await page.waitForFunction(() => { const a = document.querySelector('#app'); return !!(a && a.__vue_app__ && window.viewer); }, null, { timeout: 120000 });
    await identity(); await page.waitForTimeout(4000); await identity();
    if (!await page.$('.nge-cl-panel')) await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })));
    await page.waitForSelector('.nge-cl-panel', { timeout: 15000 });
    await page.waitForSelector('.nge-cl-gliadec-tab', { timeout: 15000 });
    check('Glia Quest tab is in the Cell Library (test site)', true);
    // Picking Glia Quest always plays Glia Quest (Ames 2026-12-20: "trying to
    // play glia quest still sends me to lost fragments somehow").
    const LOST = '720575940557202527';   // a Lost Fragment, Large
    const boot = async () => {
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => { const a = document.querySelector('#app'); return !!(a && a.__vue_app__ && window.viewer); }, null, { timeout: 120000 });
      const early = await page.evaluate(() => { document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })); return localStorage.getItem('nge_fragment_focus'); });
      await identity(); await page.waitForTimeout(4000); await identity();
      await page.evaluate(() => { window.__ngeGliaCensusServer = true; window.__ngeGliaStage2Server = true; });
      if (!await page.$('.nge-cl-panel')) await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })));
      await page.waitForSelector('.nge-cl-panel', { timeout: 15000 }); await page.waitForTimeout(1500);
      return early;
    };
    const focusNow = () => page.evaluate(() => localStorage.getItem('nge_fragment_focus'));
    const playGlia = async () => {
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } }))); await page.waitForTimeout(800);
      await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
      await page.waitForSelector('.nge-play-opt--gliadec', { timeout: 10000 }); await page.waitForTimeout(1500);
      await page.locator('.nge-play-opt--gliadec').evaluate(el => el.click()); await page.waitForTimeout(300);
      await page.locator('.nge-play-opt--gliadec').evaluate(el => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      await page.waitForSelector('.nge-orph-slimrow', { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(6000);
      return page.evaluate(() => { const r = document.querySelector('.nge-orph-slimrow'); return { id: r && r.dataset.id, text: r && r.innerText.replace(/\s+/g, ' '), focus: localStorage.getItem('nge_fragment_focus') }; });
    };
    const onGlia = x => !!x.id && GLIA.some(g => g[2] === x.id) && /Is it a glia/.test(x.text || '') && x.focus === 'gliadec';
    // Stage 2's bar, step by step (STAGE2_ONLY=1 runs just this).
    if (process.env.STAGE2_ONLY) {
      // Two real glia that were cut apart (the tutorial's pair), as if called fused in Stage 1.
      const A = [29860, 53806, 1338], B = [30108, 54118, 1338], WAS = '720575940542676088';
      gdb._state.cells.length = 0; gdb._state.fused.push({ root_id: WAS, pt: A, glia_trunks: null, glia_fused: null, submitted_at: '2026-12-20T17:00:00Z', updated_at: '2026-12-20T17:00:00Z' });
      fakeRoots = (p, since) => since ? p.map(() => WAS) : realRoots(p);
      await page.evaluate(() => { localStorage.setItem('nge_fragment_focus', 'gliadec'); sessionStorage.setItem('nge_fragment_focus', 'gliadec'); sessionStorage.setItem('nge_glia_stage', '2'); });
      await boot(); await page.locator('.nge-cl-gliadec-tab').evaluate(el => el.click());
      await page.waitForSelector('.nge-gsplit-step', { timeout: 60000 }); await page.waitForTimeout(8000);
      const say = () => page.locator('.nge-gsplit').innerText(), n = () => page.locator('.nge-gsplit-mark').count();
      const at = async (p, wait = 4000) => { await page.evaluate(q => { window.viewer.navigationState.position.value = Float32Array.from(q); }, p.map(v => v + 0.5)); await page.waitForTimeout(wait); };
      const add = async () => { await page.locator('.nge-gsplit-btn', { hasText: /^Add/ }).click(); await page.waitForTimeout(5000); };
      const sub = page.locator('.nge-gsplit-btn', { hasText: 'Submit' });
      check('it says what to do, and Submit waits', /Cut them apart \(C\)/.test(await say()) && await sub.isDisabled(), await say());
      await at([29860, 53806, 2099]); await at([1200, 1200, 1338], 6000); await add();
      check('crosshairs outside these glia are refused, with why', (await n()) === 0 && /not inside a glia|not part of these glia/.test(await say()) && await sub.isDisabled(), await say());
      await at(A); await add();
      check('inside the first glia: it is added by its ID', (await n()) === 1 && /One added/.test(await say()) && await sub.isDisabled(), await say());
      await at(A, 2500); await add();
      check('the same cell twice is refused: not cut apart', (await n()) === 1 && /same cell/.test(await say()) && await sub.isDisabled(), await say());
      await at(B); await add();
      check('the second glia is added, and Submit opens', (await n()) === 2 && /2 glia added/.test(await say()) && !(await sub.isDisabled()), await say());
      await shot('30-stage2-step');
      await page.locator('.nge-gsplit-btn', { hasText: 'Not fused' }).click(); await page.waitForTimeout(800);
      check('Not fused only picks: nothing is sent', /Press Submit to send it as just one glia/.test(await say()) && !calls.some(c => c.action === 'glia.single'), await say());
      await page.locator('.nge-gsplit-btn', { hasText: 'Not fused' }).click(); await page.waitForTimeout(300);
      await sub.click(); await page.waitForTimeout(6000);
      check('Submit has the server read both cells, and it counts', gdb._state.splits.length === 1 && gdb._state.splits[0].outcome === 'split' && new Set(gdb._state.splits[0].roots).size === 2, gdb._state.splits);
      check('one completed cell is logged', raw.some(x => x.includes('mark_complete')));
      throw 'focus only';
    }
    // The recheck: one or fused, one press each (RECHECK_ONLY=1 runs just this).
    if (process.env.RECHECK_ONLY) {
      await context.addInitScript(() => { window.__ngeGliaRecheckServer = true; });
      const R = GLIA.slice(0, 4).map(g => g[2]);
      R.forEach((id, i) => db.tables.ew_lost_fragments.push({ id: 900 + i, user_id: 'someone', player_name: 'Someone', fragment_id: id, root_id: id, group_key: 'gliadec', kind: 'glia', glia_fused: null, pt: [1, 2, 3], submitted_at: '2026-12-20T16:30:00Z' }));
      await boot();
      await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
      await page.waitForSelector('.nge-play-opt--gliarecheck', { timeout: 20000 }); await page.waitForTimeout(2500);
      const rc = await page.locator('.nge-play-opt--gliarecheck').innerText();
      check('the recheck has its own Play card under Glia Quest, with its count', /Glia Recheck/.test(rc) && /One glia, or fused\?/.test(rc) && /\b4\s*open/i.test(rc) && await page.evaluate(() => Math.abs(document.querySelector('.nge-play-opt--gliarecheck').getBoundingClientRect().left - document.querySelector('.nge-play-opt--gliadec').getBoundingClientRect().left) < 2), rc);
      const reach = await page.evaluate(() => { const sc = document.querySelector('.nge-play-screen'), c = document.querySelector('.nge-play-card'); sc.scrollTop = 0; const top = c.getBoundingClientRect().top; sc.scrollTop = 1e5; return { top, bottom: c.getBoundingClientRect().bottom, h: innerHeight }; });
      check('the whole menu can be reached, Start playing too', reach.top >= 0 && reach.bottom <= reach.h, reach);
      await shot('20-recheck-menu');
      await page.locator('.nge-play-opt--gliarecheck').evaluate(el => el.click()); await page.waitForTimeout(300);
      await page.locator('.nge-play-opt--gliarecheck').evaluate(el => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      await page.waitForSelector('.nge-grec--slim .nge-grec-one', { timeout: 30000 });
      const onScreen = () => page.evaluate(() => { const l = window.viewer.layerManager.managedLayers.find(m => m.layer?.displayState?.segmentationGroupState); return [...l.layer.displayState.segmentationGroupState.value.visibleSegments].map(String).join(); });
      const first = await onScreen(); const of = id => db.tables.ew_lost_fragments.find(r => r.fragment_id === id);
      check('Play opens one of them, alone on screen, in one thin bar', R.includes(first) && await page.evaluate(() => document.querySelector('.nge-cl-panel').getBoundingClientRect().height <= 70), first);
      await page.waitForTimeout(9000); await shot('21-recheck-slim');
      const pickIt = t => page.locator('.nge-grec-btn', { hasText: t }).click();
      const send = async t => { const was = await onScreen(); if (t !== 'Skip') await pickIt(t); await page.locator('.nge-grec-btn', { hasText: t === 'Skip' ? 'Skip' : 'Submit' }).click(); for (let i = 0; i < 40 && (await onScreen()) === was; i++) await page.waitForTimeout(250); };
      check('Submit waits for an answer', await page.locator('.nge-grec-submit').isDisabled());
      await pickIt('One'); await page.waitForTimeout(1500);
      check('picking sends nothing', of(first).glia_fused === null && (await onScreen()) === first, of(first));
      await send('Fused'); const second = await onScreen();
      check('Submit saves it and opens the next', of(first).glia_fused === 'several' && of(first).player_name === 'Someone' && second !== first && R.includes(second), of(first));
      check('it is a Quest for this player', db.tables.muller_glia_answers.filter(a => a.user_id === ME.id).length === 1);
      await send('Skip'); await send('Fused'); await send('One'); await pickIt('Fused'); await page.locator('.nge-grec-submit').click(); await page.waitForTimeout(2500);
      check('to the last one', R.every(id => of(id).glia_fused) && /Every glia is rechecked/.test(await page.locator('.nge-grec').innerText()), R.map(id => of(id).glia_fused));
      check('one Quest each, no more', db.tables.muller_glia_answers.filter(a => a.user_id === ME.id).length === 4);
      throw 'focus only';
    }
    // 1. The pick survives a page load, as when Play switches dataset to get to Retina.
    await page.evaluate(() => { localStorage.setItem('nge_fragment_focus', 'gliadec'); sessionStorage.setItem('nge_fragment_focus', 'gliadec'); });
    await boot();
    check('the Glia Quest pick survives a page load', (await focusNow()) === 'gliadec', await focusNow());
    // 2. A Lost Fragment left open comes back with the page; Glia Quest is picked.
    const seed = async (group, id, focus) => { await page.evaluate(([g, i, f]) => { window.__seed = true; localStorage.setItem('nge_fragment_focus', f); sessionStorage.setItem('nge_fragment_focus', f); sessionStorage.setItem('nge_fragment_draft', ''); for (const k of Object.keys(sessionStorage)) if (/orph|fragment/.test(k) && /draft/i.test(k)) sessionStorage.removeItem(k); sessionStorage.setItem('nge_orph_draft_v1', JSON.stringify({ group: g, id: i, root: i, form: null })); }, [group, id, focus]); };
    await seed('large', LOST, ''); await boot();
    let g1 = await playGlia();
    check('a Lost Fragment left from last time does not take over', onGlia(g1), g1);
    // 3. A Lost Fragment open right now.
    await page.evaluate(() => { const b = document.querySelector('.nge-cl-slim-expand'); if (b) b.click(); }); await page.waitForTimeout(1200);
    await page.locator('.nge-cl-orphans-tab').first().evaluate(el => el.click()); await page.waitForTimeout(1000);
    await page.locator('.nge-orph-group', { hasText: 'Large' }).first().evaluate(el => el.click()).catch(() => {}); await page.waitForTimeout(600);
    await page.locator('.nge-orph-item').first().evaluate(el => el.click()).catch(() => {}); await page.waitForTimeout(3000);
    g1 = await playGlia();
    check('a Lost Fragment open right now does not take over', onGlia(g1), g1);
    // 3b. A Rogue Nucleus open, then the Glia Quest tab (illy 2026-12-20).
    await page.evaluate(() => { const b = document.querySelector('.nge-cl-slim-expand'); if (b) b.click(); }); await page.waitForTimeout(1200);
    await page.locator('.nge-cl-rogue-tab').evaluate(el => el.click()); await page.waitForTimeout(1000);
    await page.locator('.nge-orph-item').first().evaluate(el => el.click()); await page.waitForTimeout(2500);
    const rogueForm = () => page.locator('.nge-orph-task').innerText().catch(() => '');
    check('a Rogue Nucleus is open, while playing', /nucleus/i.test(await rogueForm()) && await page.evaluate(() => /Rogue Nuclei/i.test(document.querySelector('.nge-orph-title').textContent)), (await rogueForm()).slice(0, 200));
    await page.locator('.nge-cl-gliadec-tab').evaluate(el => el.click()); await page.waitForTimeout(1200);
    check('the Glia Quest tab does not show its form', !/nucleus/i.test(await rogueForm()) && await page.evaluate(() => /Glia Quest/i.test(document.querySelector('.nge-orph-title').textContent)), (await rogueForm()).slice(0, 200));
    g1 = await playGlia();
    check('and Play there plays a glia', onGlia(g1), g1);
    // 3c. Playing a glia, then Rogue Nuclei from the Play menu (Ames 2026-12-20:
    // "I clicked Rogue Nuclei and it sent me to lost fragments with glia question").
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } }))); await page.waitForTimeout(800);
    await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
    await page.waitForSelector('.nge-play-opt--rogue', { timeout: 10000 }); await page.waitForTimeout(1500);
    await page.locator('.nge-play-opt--rogue').evaluate(el => el.click()); await page.waitForTimeout(300);
    await page.locator('.nge-play-opt--rogue').evaluate(el => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await page.waitForTimeout(8000);
    const rn = await page.evaluate(() => { const r = document.querySelector('.nge-orph-slimrow'); return { id: r && r.dataset.id, text: r && r.innerText.replace(/\s+/g, ' '), focus: localStorage.getItem('nge_fragment_focus') }; });
    check('Rogue Nuclei from the menu plays a nucleus, with no glia question', rn.focus === 'rogue' && /Rogue Nuclei/i.test(rn.text || '') && !/glia/i.test(rn.text || '') && !GLIA.some(g => g[2] === rn.id), rn);
    // 4. Five Lost Fragments started: Glia Quest has nothing to keep, so it still plays.
    const ids5 = ['720575940557202527', '720575940577383550', '720575940555664066', '720575940571100225', '720575940553063743'];
    db.tables.ew_lost_fragment_claims.push(...ids5.map(fragment_id => ({ fragment_id, user_id: ME.id, kept: true, claimed_at: new Date().toISOString() })));
    await boot(); g1 = await playGlia();
    check('five started Lost Fragments do not take over', onGlia(g1), g1);
    if (process.env.FOCUS_ONLY) throw 'focus only';
    // Back to a clean player for the rest.
    for (const t of Object.values(db.tables)) t.length = 0; calls.length = 0; raw.length = 0;
    await page.evaluate(() => { const keep = {}; for (const k of Object.keys(localStorage)) if (/auth_token|autoplayed|intro-seen|howto-seen/.test(k)) keep[k] = localStorage[k]; localStorage.clear(); Object.assign(localStorage, keep); sessionStorage.clear(); localStorage.removeItem('nge-glia-census-howto-seen'); });
    await boot(); await page.evaluate(() => { window.__ngeGliaCensusServer = false; window.__ngeGliaStage2Server = false; });
    await page.locator('.nge-cl-gliadec-tab').evaluate(el => el.click());
    await page.waitForTimeout(1500);
    const how = await page.locator('[class*="nge-qi"]').first().innerText().catch(() => '');
    check('first visit opens the Glia Quest how to', /How to do a Glia Quest/i.test(how) && /yes or no/i.test(how), how.slice(0, 300));
    check('the how to has no dashes', !/[–—]| - /.test(how), how);
    check('the how to leads with Stage 1; fused glia are cut apart in Stage 2', /This is Stage 1: is it a glia, yes or no\?/.test(how) && /No cutting or proofreading here/.test(how) && /Stage 2, where players cut them apart/.test(how), how.slice(0, 400));
    const side = await page.evaluate(() => { const i = document.querySelector('.nge-qi-img').getBoundingClientRect(), t = document.querySelector('.nge-qi-text').getBoundingClientRect(); return { w: document.querySelector('.nge-qi-img').naturalWidth, imgRight: i.right, textLeft: t.left }; });
    check('the glia picture loads, left of the words', side.w === 440 && side.imgRight <= side.textLeft, side);
    await shot('01-howto');
    await page.locator('button', { hasText: /^Close$/ }).first().evaluate(el => el.click()).catch(() => {});
    await page.waitForTimeout(500);
    const head = await page.locator('.nge-orph-head').innerText();
    check('title and countdown: 0 of 1,833', /Glia Quest/i.test(head) && /sorted 0 of 1,833/.test(head) && /1,833 to go/.test(head), head);
    check('no Lost Fragments groups on this tab', !(await page.locator('.nge-orph-groups').count()));
    const items = await page.locator('.nge-orph-item').count();
    check('the list shows the first 100, in the lab\'s order, with Show 100 more', items === 100 && (await page.locator('.nge-orph-more', { hasText: 'Show 100 more' }).count()) === 1, items);
    const firstItem = await page.locator('.nge-orph-item').first().innerText();
    check('first in the list is Final Rank 1', firstItem.includes(FIRST.id), firstItem);
    await shot('02-tab');

    await page.locator('.nge-orph-item').first().evaluate(el => el.click());
    await page.waitForTimeout(2500);
    const pos = await page.evaluate(() => Array.from(window.viewer.navigationState.position.value).map(Math.round));
    check('the view goes to the lab\'s soma point', JSON.stringify(pos) === JSON.stringify(FIRST.pt), pos);
    let root = '';
    for (let i = 0; i < 60 && !root; i++) { await page.waitForTimeout(1000); root = await page.evaluate(() => (document.querySelector('.nge-orph-task-id') || {}).textContent || ''); if (!/^\d{17,}$/.test(root.trim())) root = ''; }
    check('the segment on screen is the real one', root.trim() === FIRST.id, root);
    await page.waitForTimeout(8000);
    await page.evaluate(() => { window.__ngeGliaCensusServer = true; window.__ngeGliaStage2Server = true; });
    const task = page.locator('.nge-orph-task');
    check('no proofreading checklist and no Glia switch', !(await task.locator('.nge-orph-check:not(.nge-orph-census)').count()) && !(await task.locator('.nge-orph-gliaswitch').count()));
    check('the box asks one question, yes or no, and says not to proofread yet', (await task.locator('.nge-orph-censusyn button').allInnerTexts()).join('|') === 'Yes, one|Yes, fused|No' && /Is it a glia\?/.test(await task.innerText()) && /Do not cut or proofread yet\. Fused glia are cut apart in Stage 2\./.test(await task.innerText()));
    check('Submit waits for an answer', await task.locator('.nge-orph-submit').isDisabled());
    await task.locator('.nge-orph-census .nge-orph-info').click();
    const info = await task.locator('.nge-orph-censusinfo').innerText();
    check('the (i) says what a glia looks like, with the two examples', /column/.test(info) && /See a glia/.test(info) && /fused together/.test(info), info);
    await task.locator('.nge-orph-censusyn button', { hasText: 'Yes, one' }).click();
    check('Yes alone is enough to submit', !(await task.locator('.nge-orph-submit').isDisabled()));
    const trunkCount = () => task.locator('.nge-orph-trunk').count();
    const addAt = async p => {
      await page.evaluate(q => { window.viewer.navigationState.position.value = Float32Array.from(q); }, p);
      await page.waitForTimeout(300);
      const before = await trunkCount();
      await task.locator('.nge-orph-addtrunk').click();
      for (let i = 0; i < 40; i++) { await page.waitForTimeout(300); if ((await trunkCount()) !== before || (await task.locator('.nge-orph-census .nge-orph-note').count())) break; }
      return (await trunkCount()) > before;
    };
    check('a trunk point inside the segment is taken (real segmentation)', await addAt(FIRST.pt.map(n => n + 0.5)));
    let miss = '';
    const line = await page.evaluate(() => { const y = s => { const r = document.querySelector(s).getBoundingClientRect(); return r.top + r.height / 2; }; return Math.abs(y('.nge-orph-addtrunk') - y('.nge-orph-trunkpt')); });
    check('the coordinates sit on the button\'s own line', line < 4, line);
    // A second point in the same segment, and one outside it.
    let second = null, outside = null;
    for (const d of [8, 16, 24, 32, 48, 64, 96, 128, 160]) {
      for (const off of [[d, 0, 0], [-d, 0, 0], [0, d, 0], [0, -d, 0]]) {
        const p = FIRST.pt.map((n, i) => n + off[i] + 0.5);
        if (second && outside) break;
        const ok = await addAt(p);
        if (ok && !second) second = p;
        else if (ok && second) { await task.locator('.nge-orph-trunk .nge-orph-x').last().click(); }   // keep two
        else if (!ok && !outside) { outside = p; miss = await task.locator('.nge-orph-census').innerText(); }
      }
      if (second && outside) break;
    }
    check('a point outside the segment is refused, with why', !!outside && /not on screen|not in|empty space/i.test(miss), miss);
    check('two trunks marked', (await trunkCount()) === 2 && !!second, await trunkCount());
    check('Submit is ready', !(await task.locator('.nge-orph-submit').isDisabled()));
    await task.locator('.nge-orph-census').evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(4000);
    await shot('03-two-trunks');
    await task.locator('.nge-orph-submit').click();
    for (let i = 0; i < 30 && !db.tables.ew_lost_fragments.length; i++) await page.waitForTimeout(300);
    await page.waitForTimeout(1200);
    const sent = calls.find(c => c.action === 'fragments.sortGlia');
    check('Submit sends fragments.sortGlia: yes, two trunks', sent && sent.args.sort === 'yes' && sent.args.trunks.length === 2 && sent.args.fragmentId === FIRST.id, sent && sent.args);
    const saved = db.tables.ew_lost_fragments[0];
    check('the real rules save it as glia, several, two trunks', saved && saved.group_key === 'gliadec' && saved.kind === 'glia' && saved.glia_fused === 'several' && saved.glia_count === 2, saved);
    check('it counts as a Quest: a yes vote in the Glia Quest\'s first stage', db.tables.muller_glia_answers.length === 1 && db.tables.muller_glia_answers[0].answer === 'yes', db.tables.muller_glia_answers);
    check('no mark_complete: a glia is a Quest, not a completed cell', !raw.some(x => x.includes('mark_complete')));
    const h2 = await page.locator('.nge-orph-head').innerText();
    check('the countdown moves to 1 of 1,833', /sorted 1 of 1,833/.test(h2), h2);
    const dismiss = async () => { for (let i = 0; i < 3; i++) { const x = page.getByText('Click to dismiss').first(); if (await x.count()) { await x.click().catch(() => {}); await page.waitForTimeout(700); } } };
    await dismiss();
    await shot('04-sent');

    // The second one: not a glia, a bipolar.
    await page.locator('.nge-orph-item').nth(1).evaluate(el => el.click());
    for (let i = 0; i < 60; i++) { await page.waitForTimeout(500); if (((await page.evaluate(() => (document.querySelector('.nge-orph-task-id') || {}).textContent || '')).trim()) === SECOND.id) break; }
    await task.locator('.nge-orph-censusyn button', { hasText: /^No$/ }).click();
    await task.locator('.nge-orph-census .nge-orph-typebtn').click();
    await page.waitForTimeout(300);
    const opts = (await page.locator('.nge-orph-typelist .nge-orph-typeopt').allInnerTexts()).map(o => o.trim());
    check('the type list is the INL list without the glia, Other last', opts.length === 8 && !opts.some(o => /glia/i.test(o)) && opts.includes('Other') && opts.includes('Bipolar'), opts);
    await shot('05-type-list');
    await page.locator('.nge-orph-typelist .nge-orph-typeopt', { hasText: /^Bipolar$/ }).click();
    await task.locator('.nge-orph-submit').click();
    for (let i = 0; i < 30 && db.tables.ew_lost_fragments.length < 2; i++) await page.waitForTimeout(300);
    const ng = db.tables.ew_lost_fragments.find(r => r.fragment_id === SECOND.id);
    check('not a glia is saved with its type, and is a Quest too', ng && ng.kind === 'not_glia' && ng.glia_type === 'Bipolar' && db.tables.muller_glia_answers.length === 2 && db.tables.muller_glia_answers[1].answer === 'no', ng);

    // What the sheet job writes to "Pyr Glia Dec 2026".
    const sheetCalls = [];
    const colF = [[''], ['Segment ID'], ...GLIA.map(r => [r[2]])];
    const out = await lf.syncSheet({ sb: db.sb, sheets: async (p, init = {}) => {
      sheetCalls.push([decodeURIComponent(p), init.method || 'GET', init.body ? JSON.parse(init.body) : null]);
      if (/Sheet1!F1:F2000/.test(decodeURIComponent(p))) return { values: colF };
      return {};
    } });
    const batches = sheetCalls.filter(c => /values:batchUpdate/.test(c[0])).map(c => c[2].data);
    check('the sheet job fills rows 3 and 4 of the glia sheet, nothing else', out.written === 2 && batches.length === 2 && batches[0][0].range === 'Sheet1!H3:K3' && batches[1][0].range === 'Sheet1!H4:K4'
      && sheetCalls.every(c => c[0].startsWith('17R-G3I4Zl1YvMcmhD_G1jZ2rPjqiVOjp1-8dnOh96Y4/')), sheetCalls.map(c => c[0]));
    check('row 3: 2 glia, Several glia merged, Complete, both trunk points in the notes', batches[0] && batches[0][0].values[0][0] === '2' && batches[0][0].values[0][2] === 'Several glia merged' && batches[0][1].values[0][0] === 'Complete' && /^Trunk points: \(/.test(batches[0][2].values[0][1]), batches[0]);
    check('row 4: Bipolar, Not a glia, Wrong Type', batches[1] && batches[1][0].values[0][1] === 'Bipolar' && batches[1][0].values[0][2] === 'Not a glia' && batches[1][1].values[0][0] === 'Wrong Type', batches[1]);
    fs.writeFileSync(path.join(OUT, 'sheet-writes.json'), JSON.stringify(sheetCalls, null, 1));

    // The Play menu: Glia Quest under Quests.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })));
    await page.waitForTimeout(800);
    await page.locator('.nge-cl-play-here').first().evaluate(el => el.click()).catch(() => {});
    await page.waitForSelector('.nge-play-opt--gliadec', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const card = await page.locator('.nge-play-opt--gliadec').innerText().catch(() => '');
    const menu = await page.evaluate(() => {
      const L = el => el && Math.round(el.getBoundingClientRect().left);
      const g = document.querySelector('.nge-play-opt--gliadec'), cq = [...document.querySelectorAll('.nge-play-opt')].find(o => /Cilia Quest/.test(o.textContent));
      return { g: L(g), cq: L(cq) };
    });
    check('the Play menu has a Glia Quest card under Quests, with its count', /Glia Quest/.test(card) && /1,831/.test(card) && menu.g === menu.cq, { card, menu });
    check('the card says how many are done', /2\s*done/i.test(await page.locator('.nge-play-opt--gliadec .nge-play-done').innerText().catch(() => '')));
    check('its numbers do not run into its words', await page.evaluate(() => { const c = document.querySelector('.nge-play-opt--gliadec'), g = c.querySelector('.nge-play-gauge').getBoundingClientRect(); return [...c.querySelectorAll('.nge-play-opt-where, .nge-play-you, .nge-play-acts button')].every(e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return b.right <= g.left || b.bottom <= g.top || b.top >= g.bottom; }); }));
    await page.waitForTimeout(3500);
    await shot('06-play-menu');
    const c2 = await page.locator('.nge-play-opt--gliasplit').innerText().catch(() => '');
    check('Glia Stage 2 has its own card under Map neurons, with its count', /Glia Stage 2/.test(c2) && /Split fused glia/.test(c2) && await page.evaluate(() => Math.abs(document.querySelector('.nge-play-opt--gliasplit').getBoundingClientRect().left - document.querySelector('.nge-play-opt--rogue').getBoundingClientRect().left) < 2) && /\b1\s*open/i.test(c2), c2);
    await page.evaluate(() => { const g = document.querySelector('.nge-play-opt--gliadec'); g.querySelectorAll('.nge-play-open b')[0].textContent = '1,007'; g.querySelectorAll('.nge-play-open b')[1].textContent = '1,822'; g.click(); });
    await page.waitForTimeout(600);
    const acts = await page.evaluate(() => { const g = document.querySelector('.nge-play-opt--gliadec'), a = g.querySelector('.nge-play-acts'); const r = document.createElement('button'); r.className = 'nge-play-resume'; r.textContent = 'Resume'; for (const n of a.getAttributeNames()) if (n.startsWith('data-v')) r.setAttribute(n, ''); if (a.children.length < 2) a.append(r); const k = [...a.children].map(x => x.getBoundingClientRect()), ga = g.querySelector('.nge-play-gauge').getBoundingClientRect(), out = { one: k.length === 2 && Math.abs(k[0].top - k[1].top) < 2, clear: k[1].right <= ga.left, in: ga.right <= g.getBoundingClientRect().right, n: k.length }; return out; });
    check('How it works and Resume share a line, clear of the numbers', acts.one && acts.clear && acts.in, acts);
    await shot('06b-play-menu-picked');
    const cards = await page.evaluate(() => [...document.querySelectorAll('.nge-play-opt')].filter(o => /^\s*Glia Quest/.test(o.textContent)).length);
    check('one Glia Quest card, no Coming soon beside it', cards === 1 && !/Coming soon/i.test(card), cards);

    // Switch Dataset: one column, EyeWire II first, the Sandbox under the live datasets.
    await page.evaluate(() => { const x = document.querySelector('.nge-play-screen'); if (x) x.click(); });
    await page.locator('button', { hasText: /Data:/ }).first().evaluate(el => el.click());
    await page.waitForSelector('.nge-dataset-panel');
    await page.waitForTimeout(3500);
    const sw = await page.evaluate(() => ({ labels: [...document.querySelectorAll('.nge-ds-section--production .nge-ds-card-label, .nge-ds-section--sandbox .nge-ds-card-label')].map(e => e.textContent.trim()),
      secs: [...document.querySelectorAll('.nge-ds-section')].map(e => ({ t: e.querySelector('.nge-ds-section-title').textContent, x: Math.round(e.getBoundingClientRect().left), y: Math.round(e.getBoundingClientRect().top) })),
      modes: [...document.querySelectorAll('.nge-ds-card--top .nge-ds-task--mode')].map(e => e.textContent.trim()) }));
    check('Switch Dataset: EyeWire II, MEC, then the Sandbox (this player has no FlyWire)', /EyeWire II/.test(sw.labels[0]) && /Entorhinal/.test(sw.labels[1]) && /Sandbox/.test(sw.labels[sw.labels.length - 1]), sw);
    check('one column: Production, Sandbox, View Only', sw.secs.map(x => x.t).join('|') === 'Production Data|Sandbox|View Only' && new Set(sw.secs.map(x => x.x)).size === 1, sw.secs);
    check('the Retina card has Glia Quest with its count', sw.modes.some(m => /Glia Quest.*1,831 open/.test(m)), sw.modes);
    await shot('08-switch-dataset');
    await page.locator('.nge-ds-task--mode', { hasText: 'Glia Quest' }).evaluate(el => el.click());

    // The Play loop: the slim box, its answers, and on to the next segment.
    await page.waitForSelector('.nge-orph-slimrow', { timeout: 30000 });
    await page.waitForTimeout(5000);
    const slimId = () => page.evaluate(() => (document.querySelector('.nge-orph-slimrow') || { dataset: {} }).dataset.id || '');
    const third = await slimId();
    check('Play opens the next segment in rank order, in the slim box', third === GLIA[2][2] && /Glia Quest/i.test(await page.locator('.nge-orph-slimrow').innerText()), third);
    // One thin bar, nothing under it (Ames 2026-12-18: "a very slim bar").
    const barBox = () => page.evaluate(() => {
      const row = document.querySelector('.nge-orph-slimrow'), kids = [...row.children].filter(k => k.offsetWidth).map(k => { const b = k.getBoundingClientRect(); return [k.className || k.tagName, Math.round(b.left), Math.round(b.right), Math.round(b.top + b.height / 2)]; });
      const p = document.querySelector('.nge-cl-panel').getBoundingClientRect();
      return { panel: [Math.round(p.width), Math.round(p.height)], row: Math.round(row.getBoundingClientRect().height), kids, overflow: row.scrollWidth - row.clientWidth };
    });
    const thin = b => b.panel[1] <= 70 && b.overflow <= 0 && Math.max(...b.kids.map(k => k[3])) - Math.min(...b.kids.map(k => k[3])) <= 3 && b.kids.every((k, i) => !i || k[1] >= b.kids[i - 1][2]);
    let bb = await barBox();
    check('slim is one thin bar with the question in it, nothing under it', thin(bb) && !(await page.locator('.nge-orph--slim .nge-orph-task').count()) && /Is it a glia\?/.test(await page.locator('.nge-orph-slimrow').innerText()) && /No cutting yet/.test(await page.locator('.nge-orph-slimrow').innerText()), bb);
    console.log('bar ' + JSON.stringify(bb));
    await dismiss();
    await shot('07-slim-before');
    check('Submit waits for an answer in the bar', await page.locator('.nge-orph-slimrow .nge-orph-complete').isDisabled());
    await page.locator('.nge-orph--slim .nge-orph-censusyn button', { hasText: 'Fused' }).click();
    await page.waitForTimeout(400);
    bb = await barBox();
    check('answering does not grow the bar', thin(bb), bb);
    // Dragged narrow, it wraps: nothing overlaps or is cut off.
    const squeezed = await page.evaluate(async () => {
      const p = document.querySelector('.nge-cl-panel'), was = p.style.width; p.style.width = '460px'; await new Promise(r => setTimeout(r, 500));
      const row = document.querySelector('.nge-orph-slimrow'), k = [...row.children].map(c => c.getBoundingClientRect());
      const hit = k.some((a, i) => k.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      const out = { hit, over: row.scrollWidth - row.clientWidth, h: Math.round(p.getBoundingClientRect().height) }; p.style.width = was; await new Promise(r => setTimeout(r, 300)); return out;
    });
    check('dragged narrow, the bar wraps with nothing overlapping', !squeezed.hit && squeezed.over <= 0, squeezed);
    await dismiss();
    await shot('07-slim');
    await page.locator('.nge-orph-complete').evaluate(el => el.click());
    for (let i = 0; i < 60 && (await slimId()) !== GLIA[3][2]; i++) await page.waitForTimeout(500);
    const t3 = db.tables.ew_lost_fragments.find(r => r.fragment_id === GLIA[2][2]);
    check('Yes, fused in the bar is one press, saved as several glia', t3 && t3.kind === 'glia' && t3.glia_fused === 'several' && !(t3.glia_trunks || []).length, t3);
    check('and the next segment opens by itself', (await slimId()) === GLIA[3][2], await slimId());
    // "Take the tutorial" in the how to opens Nseraf's glia tutorial.
    bb = await barBox();
    check('and the bar is as thin on the next segment, unanswered', thin(bb) && !(await page.locator('.nge-orph-slimrow .nge-orph-censusyn .on').count()), bb);
    await page.locator('.nge-orph--slim .nge-orph-help-btn', { hasText: '?' }).first().evaluate(el => el.click());
    await page.waitForTimeout(800);
    await page.locator('a[data-nge-action="glia-tutorial"]').first().evaluate(el => el.click());
    let tut = '';
    for (let i = 0; i < 40 && !tut; i++) { await page.waitForTimeout(500); tut = await page.evaluate(() => (document.body.textContent.match(/This guide is by\s*Nseraf/) || [''])[0]); }
    check('Take the tutorial opens the Müller glia tutorial', !!tut && !(await page.$('.nge-qi')), tut);
    await page.evaluate(() => { const x = document.createElement('style'); x.textContent = '.introductionStep { display: block !important; }'; document.head.appendChild(x); });
    await page.waitForTimeout(2500);
    await shot('09-tutorial');

    // ── Stage 2: split fused glia ──
    await page.evaluate(() => { for (const s of document.querySelectorAll('style')) if (/introductionStep \{ display: block/.test(s.textContent)) s.remove(); });
    const f3 = db.tables.ew_lost_fragments.find(r => r.fragment_id === GLIA[2][2]);
    gdb._state.fused.push({ ...f3, updated_at: f3.updated_at || f3.submitted_at });
    // From the Play menu's Stage 2 card.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } }))); await page.waitForTimeout(800);
    await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
    await page.waitForSelector('.nge-play-opt--gliasplit', { timeout: 10000 }); await page.waitForTimeout(1000);
    await page.locator('.nge-play-opt--gliasplit').evaluate(el => el.click()); await page.waitForTimeout(300);
    await page.locator('.nge-play-opt--gliasplit').evaluate(el => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await page.waitForSelector('.nge-gsplit--slim', { timeout: 30000 }).catch(() => {});
    check('its Play card opens Stage 2', (await page.locator('.nge-gsplit--slim').count()) === 1);
    await page.evaluate(() => { const b = document.querySelector('.nge-cl-slim-expand'); if (b) b.click(); });
    await page.waitForTimeout(1500);
    await page.waitForSelector('.nge-gsplit-check', { timeout: 60000 });
    const vis = () => page.evaluate(() => { const l = window.viewer.layerManager.managedLayers.find(m => m.layer?.displayState?.segmentationGroupState); return [...l.layer.displayState.segmentationGroupState.value.visibleSegments].map(String); });
    const posNow = () => page.evaluate(() => Array.from(window.viewer.navigationState.position.value).map(Math.round).join(','));
    const say = () => page.locator('.nge-gsplit').innerText();
    async function reloadChecks() {
    const listed = () => page.evaluate(() => { const l = window.viewer.layerManager.managedLayers.find(m => m.layer?.displayState?.segmentationGroupState); return [...l.layer.displayState.segmentationGroupState.value.selectedSegments].map(String); });
    // synapse123, report 801: the finished one stayed in the list, hidden.
    const after = await listed();
    check('the finished one and its cut pieces leave the segment list (801)', !after.includes(GLIA[2][2]) && !after.some(s => s.startsWith('7205759405000000')), after);
    // Nseraf 806, annkri 797: a reload kept neither the camera nor the segments.
    {
      await page.evaluate(() => { window.viewer.navigationState.position.value = Float32Array.from([39700.5, 34100.5, 430.5]); });
      await page.waitForTimeout(3000);
      const before = { pos: await posNow(), vis: await vis() };
      console.log('address before reload: ' + (await page.evaluate(() => { const h = decodeURIComponent(location.hash); const m = h.match(/"position":\[[^\]]*\]/); return location.search + ' ' + (m ? m[0] : h.slice(0, 120)); })));
      // The fake server answers late, so the page has restored its view before Stage 2 opens.
      let release; const gate = new Promise(r => { release = r; });
      await page.route(/cloudfunctions\.net|run\.app/, async r => { await gate; return r.fallback(); });
      await page.reload(); await page.waitForFunction(() => !!window.viewer, null, { timeout: 120000 }); await page.waitForTimeout(10000);
      const restored = await posNow();
      release();
      await page.waitForSelector('.nge-gsplit-step', { timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(8000);
      const back = { pos: await posNow(), vis: await vis(), restored };
      console.log('reload: before ' + JSON.stringify(before) + ' after ' + JSON.stringify(back));
      check('after a reload Stage 2 leaves the camera where the page put it, not at the glia (806)', back.pos === back.restored && back.pos !== LAB.a, back);
      check('after a reload the segments on screen stay on screen (797)', before.vis.every(s => back.vis.includes(s)), back);
    }
    }
    check('Stage 2 lists both: the lab\'s pair, and the segment called fused in Stage 1', /\b2 to (split|go)/.test(await say()), await say());
    check('it opens the Stage 1 segment first, alone on screen, with nothing marked', JSON.stringify(await vis()) === JSON.stringify([GLIA[2][2]]) && await page.locator('.nge-gsplit-check').isDisabled() && (await page.locator('.nge-gsplit-btn', { hasText: 'Not fused' }).count()) === 1, await vis());
    check('opening it holds it for this player', gdb._state.holds.length === 1 && gdb._state.holds[0].pair_segment === GLIA[2][2]);
    await page.waitForTimeout(9000);
    const markAt = async () => { const n = await page.locator('.nge-gsplit-mark').count(); await page.locator('.nge-gsplit-btn', { hasText: /^Add (another )?glia$/ }).click(); for (let i = 0; i < 40; i++) { await page.waitForTimeout(300); if ((await page.locator('.nge-gsplit-mark').count()) !== n || (await page.locator('.nge-gsplit-msg--bad').count())) break; } return (await page.locator('.nge-gsplit-mark').count()) > n; };
    check('a point in the first glia is taken (real segmentation)', await markAt(), await say());
    const base = (await posNow()).split(',').map(Number); let got = false;
    for (const off of [[8, 0, 0], [-8, 0, 0], [0, 8, 0], [0, -8, 0], [16, 0, 0], [-16, 0, 0], [0, 16, 0], [0, -16, 0], [0, 0, 2], [0, 0, -2]]) {
      if (got) break;
      await page.evaluate(q => { window.viewer.navigationState.position.value = Float32Array.from(q); }, base.map((n, i) => n + off[i] + 0.5));
      await page.waitForTimeout(500); got = await markAt();
    }
    check('and one in a second place; Check opens', got && !(await page.locator('.nge-gsplit-check').isDisabled()), await say());
    if (!got) {
      // The real cell had no second piece within reach: skip it instead, which opens the lab's pair fresh.
      await page.locator('.nge-gsplit-btn', { hasText: /^Skip$/ }).click();
      await page.waitForFunction(id => { const l = window.viewer.layerManager.managedLayers.find(m => m.layer?.displayState?.segmentationGroupState); return [...l.layer.displayState.segmentationGroupState.value.visibleSegments].map(String).includes(id); }, LAB.id, { timeout: 40000 }).catch(() => {});
      await page.waitForTimeout(2000);
      await reloadChecks();
    await page.locator('.nge-gsplit-glia', { hasText: 'Glia B' }).click();
    check('Glia B goes to its soma', (await posNow()) === LAB.b, await posNow());
      throw 'focus only';
    }
    await shot('10-stage2');
    await page.locator('.nge-gsplit-check').click();
    await page.waitForFunction(() => /still joined|not part|Could not/.test(document.querySelector('.nge-gsplit').innerText), null, { timeout: 40000 }).catch(() => {});
    check('Check reads the real cell at both points: still one, so not split', /still joined/.test(await say()) && !gdb._state.splits.length, await say());
    const doneBefore = raw.filter(x => x.includes('mark_complete')).length;
    let seen = 0; fakeRoots = async (p, since) => p.includes(LAB.a) ? realRoots(p, since) : p.map((_, i) => since ? GLIA[2][2] : String(720575940500000000n + BigInt(++seen)));
    await page.locator('.nge-gsplit-check').click();
    await page.waitForFunction(() => /That counts as a completed cell/.test(document.querySelector('.nge-gsplit').innerText), null, { timeout: 40000 }).catch(() => {});
    fakeRoots = null;
    check('once they are apart it counts, and the next one opens', gdb._state.splits.length === 1 && gdb._state.splits[0].outcome === 'split' && /Split! That counts as a completed cell/.test(await say()), await say());
    check('one completed cell is logged', raw.filter(x => x.includes('mark_complete')).length - doneBefore >= 1);
    await page.waitForFunction(id => { const l = window.viewer.layerManager.managedLayers.find(m => m.layer?.displayState?.segmentationGroupState); return [...l.layer.displayState.segmentationGroupState.value.visibleSegments].map(String).includes(id); }, LAB.id, { timeout: 40000 }).catch(() => {});
    check('the lab\'s pair has a button per glia, Check ready, and no It is one glia', (await page.locator('.nge-gsplit-glia').allInnerTexts()).join('|') === 'Glia A|Glia B' && !(await page.locator('.nge-gsplit-check').isDisabled()) && !(await page.locator('.nge-gsplit-btn', { hasText: 'Not fused' }).count()), await say());
    await reloadChecks();
    await dismiss(); await page.waitForTimeout(9000); await shot('11-stage2-lab');
    await page.locator('.nge-gsplit-q').click(); await page.waitForTimeout(6000);
    check('the how to is on screen, not faded out', await page.evaluate(() => { let o = 1; for (let e = document.querySelector('.nge-qi-text'); e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o > 0.95; }));
    const how2 = await page.locator('.nge-qi').first().innerText().catch(() => '');
    check('the how to says cuts are real, and has no dashes', /real edits/.test(how2) && /Find Path/.test(how2) && !/[–—]| - /.test(how2), how2.slice(0, 300));
    await shot('12-stage2-howto');
    await page.locator('button', { hasText: /^Close$/ }).first().evaluate(el => el.click()).catch(() => {});
    await page.locator('.nge-cl-caret').first().evaluate(el => el.click()).catch(() => {});
    await page.waitForTimeout(2500);
    check('Stage 2 has a slim bar', (await page.locator('.nge-gsplit--slim').count()) === 1);
    const h = await page.evaluate(() => { const p = document.querySelector('.nge-cl-panel'); return Math.round(p.getBoundingClientRect().height); });
    check('and it is thin', h <= 110, h);
    await page.waitForTimeout(4000); await shot('13-stage2-slim');
  } catch (e) {
    if (e !== 'focus only') check('no exception in the run', false, String(e && e.stack || e).slice(0, 600));
    await shot('zz-error').catch(() => {});
  }
  check('no merge, cut, undo or redo was sent', blocked.edits.length === 0, blocked.edits);
  console.log('Supabase calls answered here (none sent): ' + JSON.stringify(supa));
  check('the game tried no Supabase table write (all answered here anyway)', !supa.some(x => /^(POST|PATCH|DELETE|PUT) \/rest\/v1\/(?!rpc\/)/.test(x)), supa);
  check('no page errors', errors.length === 0, errors);
  console.log('refused requests to other hosts: ' + blocked.other.length + (blocked.other.length ? ' (first: ' + blocked.other.slice(0, 5).join(' | ') + ')' : ''));
  console.log(`\n${failures.length ? 'FAILED ' + failures.length : 'ALL PASSED'}; screenshots in ${OUT}`);
  await browser.close(); server.close();
  process.exit(failures.length ? 1 : 0);
})();
