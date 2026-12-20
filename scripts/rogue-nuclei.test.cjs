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

    // The server part is answered here (the real rules over a database in memory).
    await page.evaluate(() => { window.__ngeRogueServer = true; });
    await page.waitForTimeout(3000);
    check('just opening a nucleus claims nothing and saves no progress', !calls.some(c => /fragments\.(claim|progress|keep)/.test(c.action) && c.args.fragmentId === FIRST.id), calls.map(c => c.action));
    // Claim it (the real rules, in memory).
    await page.locator('.nge-orph-claimbtn').evaluate(el => el.click());
    for (let i = 0; i < 20 && !db.tables.ew_lost_fragment_claims.length; i++) await page.waitForTimeout(300);
    const cmsg = await page.locator('.nge-orph-note').allInnerTexts();
    check('Claim holds it for this player', db.tables.ew_lost_fragment_claims.some(c => c.fragment_id === FIRST.id && c.user_id === ME.id), { claims: db.tables.ew_lost_fragment_claims, cmsg, sent: calls.slice(-5).map(c => c.action) });

    // The checklist: defaults, then the player's answers.
    const task = page.locator('.nge-orph-task');
    check('Real nucleus? defaults to Yes', (await task.locator('[aria-label="Is the start point a real nucleus?"] .on').innerText()) === 'Yes');
    check('Cell looks defaults to Normal', (await task.locator('[aria-label="Does the cell look normal?"] .on').innerText()) === 'Normal');
    check('no Glia switch on a Rogue Nucleus', !(await task.locator('.nge-orph-gliaswitch').count()));
    check('one box for another cell: no "Part of it belongs to another cell?"', !(await task.locator('.nge-orph-otherli').count()) && (await task.locator('.nge-orph-piecesli').count()) === 1);
    // The point is the nucleus, already (Ames: "crosshairs default into nuclei, period").
    const pointLi = () => task.locator('.nge-orph-check--rogue li').filter({ hasText: 'in the nucleus' });
    const p0 = await pointLi().innerText();
    check('the point starts in the nucleus: no dendrite or soma choice, no red line', /Crosshairs\s*in the nucleus/.test(p0) && !/major dendrite/.test(p0) && !(await pointLi().locator('.nge-orph-note--err').count()), p0);
    check('nothing left to do about the point', !/put the crosshairs|put a point/.test(await task.innerText()), await task.innerText());
    await task.locator('[aria-label="Is the start point a real nucleus?"] button', { hasText: 'No nucleus' }).click();
    await task.locator('[aria-label="Does the cell look normal?"] button', { hasText: 'Abnormal' }).click();
    await task.locator('.nge-orph-rogueli .nge-orph-info').click();
    const info = await task.locator('.nge-orph-rinfo').innerText();
    check('the (i) under Cell looks names the blob and the Müller glia', /blob/.test(info) && /Müller glia/.test(info), info);
    await task.locator('.nge-orph-rogueli .nge-orph-typebtn').first().click();
    await page.waitForTimeout(300);
    const opts = await page.locator('.nge-orph-typelist .nge-orph-typeopt').allInnerTexts();
    check('the type list is the lab\'s INL list, Unknown read as Other', opts.length === 10 && opts.some(o => /^Other$/.test(o.trim())) && !opts.some(o => /Unknown/.test(o)) && opts.some(o => /Müller glia/.test(o)), opts);
    await shot('04-type-list');
    await page.locator('.nge-orph-typelist .nge-orph-typeopt', { hasText: /^Other$/ }).click();
    const other = task.locator('.nge-orph-rother');
    check('Other brings up a text box', (await other.count()) === 1);
    await other.fill('Looks like a pericyte');
    await task.locator('.nge-orph-piecesli .nge-orph-link').first().click();
    await task.locator('.nge-orph-piecesli .nge-orph-info').click();
    const fused = await task.locator('.nge-orph-piecesli').innerText();
    check('"Another cell fused onto it?" says how to add a fused bipolar', /bipolar/.test(fused) && /its own completed cell/.test(fused), fused);
    // One left edge (Ames: "be mindful of layout and text alignment").
    const geo = await page.evaluate(() => {
      const L = el => Math.round(el.getBoundingClientRect().left);
      const lbl = [...document.querySelectorAll('.nge-orph-check--rogue .nge-orph-lbl')].map(L);
      const ctl = [...document.querySelectorAll('.nge-orph-check--rogue .nge-orph-rrow')].map(r => { const k = r.querySelector('.nge-orph-lbl'); const n = k && k.nextElementSibling; return n ? L(n) : null; }).filter(x => x != null);
      const links = [...document.querySelectorAll('.nge-orph-task--rogue .nge-orph-piecesli > .nge-orph-row:first-child, .nge-orph-task--rogue .nge-orph-piecesli > button')].map(L);
      const note = [...document.querySelectorAll('.nge-orph-task--rogue .nge-orph-link')].filter(b => /Add a note/.test(b.textContent)).map(L);
      const info = [...document.querySelectorAll('.nge-orph-rinfo p, .nge-orph-rlinks button:first-child')].map(L);
      return { lbl, ctl, links, note, info };
    });
    const same = a => a.length > 1 && Math.max(...a) - Math.min(...a) <= 1;
    check('every label starts on one left edge', same(geo.lbl) && geo.lbl.length >= 4, geo.lbl);
    check('every answer starts on one left edge', same(geo.ctl), geo.ctl);
    check('the (i) text and its links start on the answers\' edge', same([...geo.info, geo.ctl[0]]), geo);
    check('the fused cell box starts on the labels\' edge', same([...geo.links, geo.lbl[0]]), geo);
    await page.waitForTimeout(2000);
    const prog = calls.filter(c => c.action === 'fragments.progress' && c.args.draft).pop();
    check('the answers autosave on the claim', prog && prog.args.draft.rogueNucleus === 'none' && prog.args.draft.rogueLook === 'abnormal' && prog.args.draft.rogueType === 'Unknown' && prog.args.draft.rogueTypeOther === 'Looks like a pericyte', prog && prog.args.draft);
    await task.locator('.nge-orph-piecesli .nge-orph-link', { hasText: 'No other cells' }).click().catch(() => {});
    await task.locator('.nge-orph-rogueli').evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(6000);   // tiles and the mesh
    await shot('05-checklist');

    // Use crosshairs: inside the nucleus it is taken; outside it, refused (the real segmentation).
    const readPoint = async () => {
      await pointLi().locator('button', { hasText: /Use crosshairs/ }).click();
      let m = '';
      for (let i = 0; i < 30; i++) { await page.waitForTimeout(400); m = await pointLi().innerText(); if (/In the nucleus, at|not in this nucleus|empty space|Could not/.test(m)) break; }
      return m;
    };
    let pmsg = '', outAt = null;
    for (let k = 1; k <= 30 && !outAt; k++) {
      const p = [26712.5 + 30 * k, 35891.5, 1859.5];
      await page.evaluate(q => { window.viewer.navigationState.position.value = Float32Array.from(q); }, p);
      await page.waitForTimeout(250);
      pmsg = await readPoint();
      if (/not in this nucleus/.test(pmsg)) outAt = p;
    }
    check('crosshairs outside the nucleus are refused', !!outAt, pmsg);
    await page.evaluate(p => { window.viewer.navigationState.position.value = Float32Array.from(p); }, [26712, 35891, 1859]);
    pmsg = await readPoint();
    check('crosshairs inside the nucleus are taken (real segmentation)', /In the nucleus, at 26712, 35891, 1859/.test(pmsg), pmsg);
    await task.locator('.nge-orph-check input[type=checkbox]').evaluateAll(els => els.forEach(e => { if (!e.checked) e.click(); }));
    await page.waitForTimeout(300);
    await task.locator('.nge-orph-submit').click();
    for (let i = 0; i < 30 && !db.tables.ew_lost_fragments.length; i++) await page.waitForTimeout(300);
    await page.waitForTimeout(1500);
    const sent = calls.find(c => c.action === 'fragments.submit');
    check('Complete sends the three answers with group rogue', sent && sent.args.group === 'rogue' && sent.args.rogueNucleus === 'none' && sent.args.rogueType === 'Unknown' && sent.args.rogueTypeOther === 'Looks like a pericyte' && sent.args.rogueLook === 'abnormal', sent && sent.args);
    const saved = db.tables.ew_lost_fragments[0];
    check('the real rules save it', saved && saved.rogue_nucleus === 'none' && saved.rogue_type === 'Unknown' && saved.rogue_type_other === 'Looks like a pericyte' && saved.rogue_look === 'abnormal' && saved.group_key === 'rogue', saved);
    check('the point sent is the nucleus, and its segment', saved && JSON.stringify(saved.pt) === JSON.stringify([26712, 35891, 1859]) && saved.root_id === FIRST.id, saved && [saved.pt, saved.root_id]);
    check('one CAVE cell status point was posted (answered here)', cavePoints.length === 1, cavePoints.length);
    const done = await page.locator('.nge-orph-head').innerText();
    check('the countdown moves to 1 of 97', /finished 1 of 97/.test(done), done);
    check('it counts as a completed cell (mark_complete logged, to the stand in)', raw.some(x => x.includes('mark_complete') && x.includes(FIRST.id)), raw.filter(x => /mark_complete/.test(x)));
    const dismiss = async () => { for (let i = 0; i < 3; i++) { const x = page.getByText('Click to dismiss').first(); if (await x.count()) { await x.click().catch(() => {}); await page.waitForTimeout(700); } } };
    await dismiss();
    await page.locator('.nge-orph-head').evaluate(el => el.scrollIntoView({ block: 'start' })).catch(() => {});
    await shot('06-sent');

    // A merge or cut in the cell around a nucleus keeps the nucleus, though its
    // own ID never changes: the player can move on without losing it (2026-12-18).
    const claimOf = id => db.tables.ew_lost_fragment_claims.find(c => c.fragment_id === id && c.user_id === ME.id);
    const onScreenId = async () => (await page.locator('.nge-orph-task-id').first().innerText()).trim();
    const until = async f => { for (let i = 0; i < 25 && !f(); i++) await page.waitForTimeout(300); return !!f(); };
    const press = async sel => { await page.locator(sel).first().evaluate(el => el.click()); };
    const edited = () => page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:edit-logged', { detail: { operation: 'merge' } })));
    const nextOne = async () => { const was = await onScreenId(); await page.locator('.nge-orph-controls button', { hasText: /^Next/ }).first().evaluate(el => el.click()); for (let i = 0; i < 40 && await onScreenId() === was; i++) await page.waitForTimeout(300); await page.waitForTimeout(2500); return onScreenId(); };
    const n1 = await nextOne();
    await page.waitForTimeout(4000);
    check('just looking at a nucleus CAVE has a type for claims nothing', !claimOf(n1), claimOf(n1));
    await press('.nge-orph-claimbtn'); await until(() => claimOf(n1));
    check('a claimed nucleus nobody edited is not a started one', !!claimOf(n1) && !claimOf(n1).kept, claimOf(n1));
    await edited();
    check('a merge in the cell around it makes it a started one', await until(() => claimOf(n1) && claimOf(n1).kept), claimOf(n1));
    await page.waitForTimeout(3000);
    const n2 = await nextOne();
    await press('.nge-orph-claimbtn'); await until(() => claimOf(n2));
    check('claiming another nucleus leaves the edited one theirs', n2 !== n1 && !!claimOf(n2) && !!claimOf(n1), db.tables.ew_lost_fragment_claims);
    const n3 = await nextOne();
    await press('.nge-orph-claimbtn'); await until(() => claimOf(n3));
    check('and one they never edited still goes back', !!claimOf(n3) && !claimOf(n2), db.tables.ew_lost_fragment_claims);
    await page.waitForFunction(() => document.querySelector('.nge-orph-claimbtn')?.textContent.trim() === 'Release', null, { timeout: 10000 });
    await page.evaluate(() => { document.dispatchEvent(new CustomEvent('nge:edit-logged', { detail: { operation: 'split' } })); document.querySelector('.nge-orph-claimbtn').click(); });
    await page.waitForTimeout(4000);
    check('an edit, then Release at once: it is let go, not taken back', !claimOf(n3), claimOf(n3));
    db.tables.ew_lost_fragment_claims.length = 0;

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
    check('with the sheet\'s own words', batch && JSON.stringify(batch[2].data[0].values[0]) === JSON.stringify(['No nucleus', 'Unknown', 'Not normal', 'Test Player']) && batch[2].data[1].values[0][0] === 'Complete' && /^Type: Looks like a pericyte\./.test(batch[2].data[2].values[0][2]), batch && batch[2].data);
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
    const menu = await page.evaluate(() => {
      const L = el => el && Math.round(el.getBoundingClientRect().left);
      const heads = [...document.querySelectorAll('.nge-play-sec')].map(h => h.textContent.trim());
      const rogue = document.querySelector('.nge-play-opt--rogue'), bc = [...document.querySelectorAll('.nge-play-opt')].find(o => /BC Challenge/.test(o.textContent));
      return { heads, rogueX: L(rogue), mapX: L(bc) };
    });
    check('the menu heads are Map neurons and Quests', menu.heads.includes('Map neurons') && menu.heads.includes('Quests') && !menu.heads.some(h => /Find and label/i.test(h)), menu.heads);
    check('Rogue Nuclei sits under Map neurons', menu.rogueX === menu.mapX, menu);
    await shot('07-play-menu');

    // Played: the slim box and its checklist, as players see it (Ames's screenshots).
    await page.evaluate(() => { const x = document.querySelector('.nge-play-screen'); if (x) x.click(); });
    await page.waitForTimeout(500);
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'orphans' } })));
    await page.waitForTimeout(800);
    await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
    await page.waitForSelector('.nge-orph--slim .nge-orph-complete', { timeout: 20000 });
    await page.waitForTimeout(3000);
    await page.locator('.nge-orph--slim .nge-orph-complete').first().evaluate(el => el.click());
    await page.waitForTimeout(1200);
    const slimTxt = await page.locator('.nge-orph--slim .nge-orph-task').innerText();
    check('played (slim): the checklist opens with the point in the nucleus, nothing in red', /in the nucleus/.test(slimTxt) && !(await page.locator('.nge-orph--slim .nge-orph-note--err').count()) && !/put the crosshairs|put a point/.test(slimTxt), slimTxt);
    await page.locator('.nge-orph--slim .nge-orph-rogueli .nge-orph-info').click();
    await page.locator('.nge-orph--slim .nge-orph-piecesli .nge-orph-link').first().click();
    await page.waitForTimeout(300);
    const sg = await page.evaluate(() => {
      const L = el => Math.round(el.getBoundingClientRect().left);
      const root = document.querySelector('.nge-orph--slim .nge-orph-task');
      const lbl = [...root.querySelectorAll('.nge-orph-lbl')].map(L);
      const ctl = [...root.querySelectorAll('.nge-orph-rrow')].map(r => { const n = r.querySelector('.nge-orph-lbl')?.nextElementSibling; return n ? L(n) : null; }).filter(x => x != null);
      const info = [...root.querySelectorAll('.nge-orph-rinfo p, .nge-orph-rlinks button:first-child')].map(L);
      const left = [...root.querySelectorAll('.nge-orph-piecesli > .nge-orph-row:first-child, .nge-orph-piecesli > button, .nge-orph-check--rogue ~ .nge-orph-row .nge-orph-link, .nge-orph-finishhead b, .nge-orph-check--rogue input[type=checkbox]')].map(L);
      return { lbl, ctl, info, left };
    });
    const same2 = a => a.length > 1 && Math.max(...a) - Math.min(...a) <= 1;
    check('slim: labels on one edge, answers on one edge', same2(sg.lbl) && same2(sg.ctl), sg);
    check('slim: the (i) text and links on the answers\' edge', same2([...sg.info, sg.ctl[0]]), sg);
    check('slim: heading, fused cell box and Add a note on the labels\' edge', same2([...sg.left, sg.lbl[0]]), sg);
    await shot('08-slim-checklist');
    // Skip lets the cell go for everyone (Nseraf, chat 2026-12-18): the nucleus
    // and the cell around it, its own segment, go in the activity log.
    if (!await page.$('.nge-orph-skip')) {
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'mine' } })));
      await page.waitForTimeout(800);
      await page.locator('.nge-cl-play-here').first().evaluate(el => el.click());
      await page.locator('.nge-play-opt--rogue').evaluate(el => el.click());
      await page.locator('.nge-go:not(.nge-go--alt)').evaluate(el => el.click());
      await page.waitForSelector('.nge-orph-skip', { timeout: 30000 });
    }
    await page.waitForTimeout(5000);
    const skipId = await page.evaluate(() => document.querySelector('.nge-orph-slimrow').dataset.id);
    const CELL = '720575940564483684';   // any real cell, shown beside the nucleus
    await page.evaluate(id => { const ml = window.viewer.layerManager.managedLayers.find(m => m.layer && m.layer.displayState && m.layer.displayState.segmentationGroupState); const vs = ml.layer.displayState.segmentationGroupState.value.visibleSegments; const U = [...vs][0].constructor; vs.add(U.parseString(id)); }, CELL);
    raw.length = 0;
    await page.locator('.nge-orph-skip').first().evaluate(el => el.click());
    await page.waitForTimeout(4000);
    const gone = raw.find(x => x.includes('release_task'));
    check('Skip logs the let go, with the nucleus and the cell on screen', !!gone && gone.includes(skipId) && gone.includes(CELL) && /"let_go":true/.test(gone), gone || raw.slice(0, 5));
    const nextId = await page.evaluate(() => (document.querySelector('.nge-orph-slimrow') || { dataset: {} }).dataset.id);
    check('and Play moves on to the next nucleus', !!nextId && nextId !== skipId, nextId);

    // Nothing new to give (Ames 2026-12-20, "I can't skip"): the nuclei left are
    // other players', but for one open and one this player started.
    const left = ROGUE.filter(r => !r.example && !db.tables.ew_lost_fragments.some(f => f.fragment_id === r.id)).map(r => r.id);
    const openId = nextId, mineId = left.find(id => id !== openId), others = left.filter(id => id !== openId && id !== mineId);
    const now = new Date().toISOString();
    db.tables.ew_lost_fragment_claims.length = 0;
    db.tables.ew_lost_fragment_claims.push({ fragment_id: openId, user_id: ME.id, claimed_at: now, kept: false }, { fragment_id: mineId, user_id: ME.id, claimed_at: now, kept: true },
      ...others.map(id => ({ fragment_id: id, user_id: 'u-other', claimed_at: now, kept: false })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => { const a = document.querySelector('#app'); return !!(a && a.__vue_app__ && window.viewer); }, null, { timeout: 120000 });
    await page.evaluate(() => { window.__ngeRogueServer = true; });
    await identity(); await page.waitForTimeout(4000); await identity();
    if (!await page.$('.nge-orph-skip')) {
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-cell-library', { detail: { tab: 'orphans' } })));
      await page.waitForSelector('.nge-orph-skip', { timeout: 30000 });
    }
    await page.waitForTimeout(6000);
    const onBar = () => page.evaluate(() => (document.querySelector('.nge-orph-slimrow') || { dataset: {} }).dataset.id || null);
    check('none left: the open nucleus is on the bar', (await onBar()) === openId, { bar: await onBar(), openId });
    await page.locator('.nge-orph-skip').first().evaluate(el => el.click());
    await page.waitForTimeout(6000);
    check('none left: Skip goes to the one this player started', (await onBar()) === mineId, { bar: await onBar(), mineId, openId });
    check('none left: the skipped one is free again', !db.tables.ew_lost_fragment_claims.some(c => c.fragment_id === openId), 'still held');
    if (await page.$('.nge-orph-skip')) await page.locator('.nge-orph-skip').first().evaluate(el => el.click());
    await page.waitForTimeout(6000);
    const endTxt = await page.locator('.nge-orph--slim').innerText().catch(() => '');
    check('none left: skipping that one too closes it', (await onBar()) === null, await onBar());
    check('none left: the line counts other players\' nuclei and the skips', endTxt.includes(`No new ones right now: ${others.length} are with other players, and you skipped 2.`) && !/answered every/.test(endTxt) && !/No fragment open/.test(endTxt), endTxt);
    check('none left: nothing is held by this player', !db.tables.ew_lost_fragment_claims.some(c => c.user_id === ME.id), db.tables.ew_lost_fragment_claims.filter(c => c.user_id === ME.id));
    const fit = await page.evaluate(() => { const R = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.bottom, r.left, r.right]; }; return { panel: R('.nge-cl-panel'), open: R('.nge-cl-slim-expand'), x: R('.nge-cl-slim-close'), line: R('.nge-orph-noneleft') }; });
    check('none left: both round buttons fit inside the bar', [fit.open, fit.x].every(b => b[0] >= fit.panel[0] && b[1] <= fit.panel[1]), fit);
    await shot('09-none-left');
    // The celebration, as its notification plays it.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:milestone', { detail: { track: 'rogue', value: 97 } })));
    await page.waitForTimeout(3500);
    const cm = await page.locator('.nge-cm').first().innerText().catch(() => '');
    check('the celebration names all 97 and the Achievement, with no countdown', /finished all 97 Rogue Nuclei/.test(cm) && /gets the\s+Rogue Nuclei\s+Achievement/.test(cm) && !/to go/.test(cm), cm);
    await shot('10-celebration');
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
