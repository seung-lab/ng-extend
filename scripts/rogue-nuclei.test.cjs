// Rogue Nuclei, played headless against the real Retina data (Ames 2026-12-18).
// Build:  node scripts/build-prod.js
// Run:    node scripts/rogue-nuclei.test.cjs [shots dir]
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
const ROGUE = require('../functions/rogue-nuclei.json');
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const OUT = process.argv[2] || path.join(os.tmpdir(), 'rogue-nuclei');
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

const FIRST = ROGUE.find(r => !r.example);   // rank 4, the first one played
const db = fakeDb();
const ME = { id: 'u-test', display_name: 'Test Player' };
const calls = [];
const blocked = { edits: [], other: [] };
const cavePoints = [];
/** Every call to the game's server, as sent (without its token). */
const raw = [];

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://localhost:${server.address().port}/`;
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  check('served build is this branch (bundle has Rogue Nuclei)', fs.readFileSync(path.join(DIST, 'main.bundle.js'), 'utf8').includes('How to do a Rogue Nucleus') && html.length > 0);
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  await context.addInitScript((tok) => {
    const apps = [];
    for (const host of ['https://global.daf-apis.com', 'https://minnie.microns-daf.com']) apps.push(host, host + '/', host + '/segmentation', host + '/segmentation/', host + '/meshing', host + '/meshing/', host + '/l2cache', host + '/l2cache/', host + '/nglstate', host + '/nglstate/');
    const token = { tokenType: 'Bearer', accessToken: tok, url: 'https://global.daf-apis.com/sticky_auth', appUrls: apps };
    localStorage.setItem('auth_token_v2_https://global.daf-apis.com/sticky_auth', JSON.stringify(token));
    for (const k of ['nge-cilia-training-autoplayed', 'pyr-intro-seen', 'nge-lf-howto-seen']) localStorage.setItem(k, '1');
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
    const state = { dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] }, position: FIRST ? [26712, 35891, 1859] : [0, 0, 0], layout: 'xy-3d', crossSectionScale: 1, projectionScale: 4000, layers: [
      { type: 'image', source: 'precomputed://gs://stroeh_sem_mouse_retina/image/v2', name: 'img' },
      { type: 'segmentation', source: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina', name: 'stroeh_mouse_retina' }] };
    await page.goto(BASE + '#!' + encodeURIComponent(JSON.stringify(state)), { waitUntil: 'load' });
    await page.waitForFunction(() => { const a = document.querySelector('#app'); return !!(a && a.__vue_app__ && window.viewer); }, null, { timeout: 120000 });
    await identity(); await page.waitForTimeout(4000); await identity();
    // The Cell Library, on the Rogue Nuclei tab.
    if (!await page.$('.nge-cl-panel')) await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })));
    await page.waitForSelector('.nge-cl-panel', { timeout: 15000 });
    await page.waitForSelector('.nge-cl-rogue-tab', { timeout: 15000 });
    check('Rogue Nuclei tab is in the Cell Library (test site)', true);
    await page.locator('.nge-cl-rogue-tab').evaluate(el => el.click());
    await page.waitForTimeout(1200);
    const how = await page.locator('.nge-qi, [class*="nge-qi"]').first().innerText().catch(() => '');
    await page.waitForTimeout(1500);
    check('first visit opens the Rogue Nuclei how to', /How to do a Rogue Nucleus/.test(how) && /Müller glia/.test(how) && /bipolar/.test(how), how.slice(0, 200));
    check('the how to has no dashes', !/[–—]| - /.test(how), how);
    await shot('01-howto');
    // The blob example opens the lab's own view in a new tab.
    await page.locator('a[data-nge-action="rogue-example-1"]').first().evaluate(el => el.click());
    const opened = await page.evaluate(() => window.__opened.slice());
    check('"This blob" opens the lab\'s example view', opened.some(u => u.endsWith('#!middleauth+https://global.daf-apis.com/nglstate/api/v1/5746980985241600')), opened);
    await page.locator('button', { hasText: /^Close$/ }).first().evaluate(el => el.click()).catch(() => {});
    await page.waitForTimeout(500);
    const head = await page.locator('.nge-orph-head').innerText();
    check('title and countdown: 0 of 97, 97 to go', /Rogue Nuclei/i.test(head) && /finished 0 of 97/.test(head) && /97 to go/.test(head), head);
    check('the Lost Fragments groups are not shown on this tab', !(await page.locator('.nge-orph-groups').count()));
    const items = await page.locator('.nge-orph-item').count();
    check('the list holds the 97 nuclei to play (the 3 examples left out)', items === 97, items);
    await shot('02-tab');

    // Open the first nucleus and watch the real data load.
    await page.locator('.nge-orph-item').first().evaluate(el => el.click());
    await page.waitForTimeout(2500);
    const pos = await page.evaluate(() => Array.from(window.viewer.navigationState.position.value).map(Math.round));
    check('the view goes to the nucleus\'s coordinates', JSON.stringify(pos) === JSON.stringify([26712, 35891, 1859]), pos);
    const visible = () => page.evaluate(() => { const ml = window.viewer.layerManager.managedLayers.find(m => m.layer && m.layer.displayState && m.layer.displayState.segmentationGroupState); return ml ? [...ml.layer.displayState.segmentationGroupState.value.visibleSegments].map(String) : []; });
    check('the nucleus segment is shown', (await visible()).includes(FIRST.id), await visible());
    // The real graph answers: the root under the nucleus point is the nucleus segment.
    let root = '';
    for (let i = 0; i < 60 && !root; i++) { await page.waitForTimeout(1000); root = await page.evaluate(() => (document.querySelector('.nge-orph-task-id') || {}).textContent || ''); if (!/^\d{17,}$/.test(root.trim())) root = ''; }
    check('the segment ID on screen is the real one', root.trim() === FIRST.id, root);
    const meta = await page.locator('.nge-orph-task-meta').innerText();
    check('the line under the ID gives the nucleus volume and distance', /nucleus 293 µm³, 185 µm from the center/.test(meta), meta);
    await page.waitForTimeout(8000);   // tiles and the mesh
    await shot('03-nucleus-open');

    // As the test site has it now (the server part not deployed): nothing is sent.
    const before = calls.length;
    await page.locator('.nge-orph-claimbtn').evaluate(el => el.click());
    await page.waitForTimeout(1200);
    const pre = await page.locator('.nge-orph-note').allInnerTexts();
    check('preview (server not deployed): Claim sends nothing and says why', calls.length === before && pre.some(t => /Preview: Rogue Nuclei saves nothing yet/.test(t)) && !db.tables.ew_lost_fragment_claims.length, { pre, sent: calls.slice(before).map(c => c.action) });
    check('preview: the tab says it is a preview', /Preview: Rogue Nuclei saves nothing yet/.test(await page.locator('.nge-orph-head').innerText()));
    await shot('03b-preview');
    // From here the server part is answered here, as it would be once deployed.
    await page.evaluate(() => { window.__ngeRogueServer = true; });
    // Claim it (the real rules, in memory).
    await page.locator('.nge-orph-claimbtn').evaluate(el => el.click());
    await page.waitForTimeout(1500);
    check('Claim holds it for this player', db.tables.ew_lost_fragment_claims.some(c => c.fragment_id === FIRST.id && c.user_id === ME.id), db.tables.ew_lost_fragment_claims);

    // The checklist: defaults, then the player's answers.
    const task = page.locator('.nge-orph-task');
    const on = sel => task.locator(sel + ' button.on').allInnerTexts();
    check('Real nucleus? defaults to Yes', (await on('[aria-label="Is the start point a real nucleus?"]').catch(() => [])).join() === 'Yes' || (await task.locator('[aria-label="Is the start point a real nucleus?"] .on').innerText()) === 'Yes');
    check('Cell looks defaults to Normal', (await task.locator('[aria-label="Does the cell look normal?"] .on').innerText()) === 'Normal');
    check('no Glia switch on a Rogue Nucleus', !(await task.locator('.nge-orph-gliaswitch').count()));
    check('Crosshairs in starts on soma', (await task.locator('.nge-orph-check .nge-orph-seg .on').first().innerText()) === 'soma');
    await task.locator('[aria-label="Is the start point a real nucleus?"] button', { hasText: 'No nucleus' }).click();
    await task.locator('[aria-label="Does the cell look normal?"] button', { hasText: 'Abnormal' }).click();
    await task.locator('.nge-orph-rogueli .nge-orph-info').click();
    const info = await task.locator('.nge-orph-rogueli .nge-orph-gliainfo').innerText();
    check('the (i) under Cell looks names the blob and the Müller glia', /blob/.test(info) && /Müller glia/.test(info), info);
    await task.locator('.nge-orph-typeli .nge-orph-typebtn').first().click();
    await page.waitForTimeout(300);
    const opts = await page.locator('.nge-orph-typelist .nge-orph-typeopt').allInnerTexts();
    check('the type list is the lab\'s INL list (9 and Not sure)', opts.length === 10 && opts.some(o => /Bipolar/.test(o)) && opts.some(o => /Müller glia/.test(o)) && !opts.some(o => /ON SAC|OFF SAC/.test(o)), opts);
    await shot('04-type-list');
    await page.locator('.nge-orph-typelist .nge-orph-typeopt', { hasText: /^Bipolar$/ }).click();
    check('no "type your own" box for a Rogue Nucleus', !(await task.locator('.nge-orph-typeli input[placeholder="Or type your own"]').count()));
    await task.locator('.nge-orph-piecesli .nge-orph-link').first().click();
    await task.locator('.nge-orph-piecesli .nge-orph-info').click();
    const fused = await task.locator('.nge-orph-piecesli').innerText();
    check('"Another cell fused onto it?" says how to add a fused bipolar', /bipolar/.test(fused) && /its own completed cell/.test(fused), fused);
    await page.waitForTimeout(2000);
    const prog = calls.filter(c => c.action === 'fragments.progress' && c.args.draft).pop();
    check('the answers autosave on the claim', prog && prog.args.draft.rogueNucleus === 'none' && prog.args.draft.rogueLook === 'abnormal' && prog.args.draft.rogueType === 'Bipolar', prog && prog.args.draft);
    await task.locator('.nge-orph-piecesli .nge-orph-link', { hasText: 'No other cells' }).click().catch(() => {});
    await shot('05-checklist');

    // Complete: on the nucleus the crosshairs are refused (it is its own segment);
    // walked out from it, they find the cell around it (the real segmentation).
    const pointLi = () => task.locator('.nge-orph-check li').filter({ hasText: 'Crosshairs in' });
    const readPoint = async () => {
      await pointLi().locator('button', { hasText: /Use crosshairs|Read again/ }).click();
      let m = '';
      for (let i = 0; i < 30; i++) { await page.waitForTimeout(400); m = await pointLi().innerText(); if (/on the nucleus|Cell \S+, at|start segment|empty space|Could not/.test(m)) break; }
      return m;
    };
    // "Real nucleus" for this part (the answer is set back to No nucleus after).
    await task.locator('[aria-label="Is the start point a real nucleus?"] button', { hasText: 'Yes' }).click();
    await page.evaluate(p => { window.viewer.navigationState.position.value = Float32Array.from(p); }, [26712.5, 35891.5, 1859.5]);
    const onNuc = await readPoint();
    check('crosshairs on the nucleus are refused: put them in the soma around it', /on the nucleus/.test(onNuc), onNuc);
    let pmsg = '', cellAt = null;
    for (let k = 1; k <= 30 && !cellAt; k++) {
      const p = [26712.5 + 30 * k, 35891.5, 1859.5];
      await page.evaluate(q => { window.viewer.navigationState.position.value = Float32Array.from(q); }, p);
      await page.waitForTimeout(250);
      pmsg = await readPoint();
      if (/Cell \S+, at/.test(pmsg)) cellAt = p;
    }
    check('walked out of the nucleus, the crosshairs find its cell (real segmentation)', !!cellAt, pmsg);
    await task.locator('[aria-label="Is the start point a real nucleus?"] button', { hasText: 'No nucleus' }).click();
    await page.waitForTimeout(1500);
    pmsg = await pointLi().innerText();
    check('the cell is still the one picked after the nucleus answer changed', /Cell \S+, at/.test(pmsg), pmsg);
    await page.waitForTimeout(8000);   // the cell's mesh
    await task.locator('.nge-orph-rogueli').evaluate(el => el.scrollIntoView({ block: 'start' }));
    await shot('05b-cell-picked');
    await task.locator('.nge-orph-check input[type=checkbox]').evaluateAll(els => els.forEach(e => { if (!e.checked) e.click(); }));
    await page.waitForTimeout(300);
    await task.locator('.nge-orph-submit').click();
    for (let i = 0; i < 30 && !db.tables.ew_lost_fragments.length; i++) await page.waitForTimeout(300);
    await page.waitForTimeout(1500);
    const sent = calls.find(c => c.action === 'fragments.submit');
    check('Complete sends the three answers with group rogue', sent && sent.args.group === 'rogue' && sent.args.rogueNucleus === 'none' && sent.args.rogueType === 'Bipolar' && sent.args.rogueLook === 'abnormal', sent && sent.args);
    const saved = db.tables.ew_lost_fragments[0];
    check('the real rules save it (rogue_nucleus, rogue_type, rogue_look)', saved && saved.rogue_nucleus === 'none' && saved.rogue_type === 'Bipolar' && saved.rogue_look === 'abnormal' && saved.group_key === 'rogue', saved);
    check('the cell sent is the one around the nucleus, not the nucleus', saved && /^\d{17,}$/.test(String(saved.root_id)) && saved.root_id !== FIRST.id, saved && saved.root_id);
    check('one CAVE cell status point was posted (answered here)', cavePoints.length === 1, cavePoints.length);
    const done = await page.locator('.nge-orph-head').innerText();
    check('the countdown moves to 1 of 97', /finished 1 of 97/.test(done), done);
    check('it counts as a completed cell (mark_complete logged, to the stand in)', raw.some(x => x.includes('mark_complete') && x.includes(FIRST.id)), raw.filter(x => /mark_complete/.test(x)));
    const dismiss = async () => { for (let i = 0; i < 3; i++) { const x = page.getByText('Click to dismiss').first(); if (await x.count()) { await x.click().catch(() => {}); await page.waitForTimeout(700); } } };
    await dismiss();
    await page.locator('.nge-orph-head').evaluate(el => el.scrollIntoView({ block: 'start' })).catch(() => {});
    await shot('06-sent');

    // What the sheet job would write to the lab's sheet, rows in the sheet's order.
    const sheetCalls = [];
    const colE = [[''], ['Nucleus ID'], ...ROGUE.map(r => [r.id])];
    const out = await lf.syncSheet({ sb: db.sb, sheets: async (p, init = {}) => {
      sheetCalls.push([decodeURIComponent(p), init.method || 'GET', init.body ? JSON.parse(init.body) : null]);
      if (/Sheet1!E1:E400/.test(decodeURIComponent(p))) return { values: colE };
      return { updates: { updatedRange: 'Results!A9:P9' } };
    } });
    const batch = sheetCalls.find(c => /values:batchUpdate/.test(c[0]));
    const rowN = ROGUE.findIndex(r => r.id === FIRST.id) + 3;
    check(`the sheet job fills row ${rowN} (rank ${FIRST.rank}): H:K, N:O, Q:S`, out.written === 1 && batch && JSON.stringify(batch[2].data.map(d => d.range)) === JSON.stringify([`Sheet1!H${rowN}:K${rowN}`, `Sheet1!N${rowN}:O${rowN}`, `Sheet1!Q${rowN}:S${rowN}`]), batch && batch[2]);
    check('with the sheet\'s own words', batch && JSON.stringify(batch[2].data[0].values[0]) === JSON.stringify(['No nucleus', 'Bipolar', 'Not normal', 'Test Player']) && batch[2].data[1].values[0][0] === 'Complete', batch && batch[2].data);
    fs.writeFileSync(path.join(OUT, 'sheet-writes.json'), JSON.stringify(sheetCalls, null, 1));

    // The Play menu card, from the Cell Library's Play bar on My Cells (the dock waits out the tutorial).
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })));
    await page.waitForTimeout(800);
    const bar = await page.locator('.nge-cl-play-here').first().innerText().catch(() => '');
    if (/^play$/i.test(bar.trim())) await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
    else await page.evaluate(() => { const v = document.querySelector('#app').__vue_app__; void v; });
    await page.waitForSelector('.nge-play-opt--rogue', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const card = await page.locator('.nge-play-opt--rogue').innerText().catch(() => '');
    check('the Play menu has a Rogue Nuclei card with its count (96 open after one done)', /Rogue Nuclei/.test(card) && /96/.test(card), { bar, card });
    await shot('07-play-menu');
  } catch (e) {
    check('no exception in the run', false, String(e && e.stack || e).slice(0, 600));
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
