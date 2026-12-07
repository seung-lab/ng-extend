// Community milestones, headless (Ames 2026-11-20).
// Build:  node scripts/build-prod.js
// Serve:  python -m http.server 3583 --directory dist/min
// Run:    node scripts/community-milestone.test.cjs [base url] [screenshot dir]
// Checks, on a local build with the server's two tables answered here:
//   a fresh cells 5,000 milestone (banner true) shows the banner once, with
//     CONGRATS!, the line, the countdown from the live count, and Nurro flying;
//   the X closes it and it does not come back on reload;
//   its notification plays it again when clicked, Nurro too; only the newest
//     milestone notification stays in the feed;
//   a milestone over 7 days old does not play by itself;
//   two recent milestones never queue: one plays, closing it brings no other;
//   a milestone with banner false (inside the week) never pops up;
//   a Lost Fragments count over 500 shows the same banner for Lost Fragments;
//   Dataset Stats shows the next milestone.
// Nothing reaches production: every server call is answered here.
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://localhost:3583/';
const SHOTS = process.argv[3] || '';
const HIDE_CSS = '.nge-login-blocker, .nge-login-modal, .nge-mw-blocker { display: none !important; }';
const json = (b, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' : ' + JSON.stringify(detail).slice(0, 400) : '')); };

const now = () => new Date().toISOString();
const PROGRESS = [{ track: 'cells', count: 5012 }, { track: 'edits', count: 61234 }, { track: 'players', count: 58 }, { track: 'fragments', count: 590 }, { track: 'quests', count: 2510 }];
const OLD_NOTE = { id: 990000, title: '🎊 Together we completed 4,000 cells', target_type: 'all', target_id: null, image_url: null, thumbnail_url: null,
  body: 'Congrats! Together we just completed 4,000 cells. A Pyr community milestone.\n\n[See the celebration again](#nge-milestone=cells:4000)' };
const NOTE = { id: 990001, title: '🎊 Together we completed 5,000 cells', target_type: 'all', target_id: null, image_url: null, thumbnail_url: null,
  body: 'Congrats! Together we just completed 5,000 cells. A Pyr community milestone. 4,988 to go until 10,000.\n\n[See the celebration again](#nge-milestone=cells:5000)' };

async function open(context, page, fragments) {
  const state = { dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] }, position: [38932, 41971, 1222], layout: '3d', layers: [
    { type: 'segmentation', source: { url: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina' }, name: 'stroeh_mouse_retina' }] };
  await page.goto(BASE + '#!' + encodeURIComponent(JSON.stringify(state)), { waitUntil: 'load' });
  await page.waitForFunction(() => { const a = document.querySelector('#app'); return !!(a && a.__vue_app__ && window.viewer); }, null, { timeout: 120000 });
  await page.waitForTimeout(2000);
  // Watch for Nurro: flyNurroAcross puts his picture on the page at z-index 99999.
  await page.evaluate(() => {
    window.__nurro = 0;
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'IMG' && n.style && n.style.zIndex === '99999') window.__nurro++; })
      .observe(document.body, { childList: true });
  });
  await page.evaluate(({ css, admin }) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const login = pinia._s.get('login');
    if (login && Array.isArray(login.sessions) && login.sessions.length === 0) login.sessions.push({ name: 'Test Player', email: 't@example.org', hostname: 'test' });
    const pb = pinia._s.get('proofreadingBackend');
    if (pb) { try { pb.userId = 'test-user'; pb.userName = 'Test Player'; pb.username = 'testplayer'; if (admin) pb.isAdmin = true; } catch (e) {} }
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  }, { css: HIDE_CSS, admin: !!fragments });
  await page.waitForTimeout(4000);
  await page.evaluate(() => document.querySelectorAll('.introductionStep, .introductionStepAnchor, .nge-login-skip').forEach(e => e.remove()));
}
const banner = (page) => page.evaluate(() => {
  const b = document.querySelector('.nge-cm');
  if (!b) return null;
  return { congrats: b.querySelector('.nge-cm-congrats').textContent.trim(), sub: b.querySelector('.nge-cm-sub').textContent.trim(),
    next: b.querySelector('.nge-cm-next').textContent.trim(), frame: !!b.querySelector('.nge-cm-frame svg'),
    top: Math.round(b.getBoundingClientRect().top), center: Math.round(b.getBoundingClientRect().left + b.getBoundingClientRect().width / 2), vw: innerWidth };
});

async function run(browser, opts) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await context.addInitScript((seen) => {
    const apps = [];
    for (const host of ['https://global.daf-apis.com', 'https://global.brain-wire-test.org', 'https://minnie.microns-daf.com']) apps.push(host, host + '/', host + '/nglstate/');
    const token = { tokenType: 'Bearer', accessToken: 'test-token', url: 'https://global.daf-apis.com/sticky_auth', appUrls: apps };
    for (const u of ['https://global.daf-apis.com/sticky_auth', 'https://global.brain-wire-test.org/sticky_auth']) { try { localStorage.setItem('auth_token_v2_' + u, JSON.stringify(token)); } catch (e) {} }
    try { localStorage.setItem('nge-cilia-training-autoplayed', '1'); localStorage.setItem('pyr-intro-seen', '1');
      // The Datasets Unlocked day flyby (ChatPanel, Nov 20 only) would count as a second Nurro.
      localStorage.setItem('nge-nurro-flyby-at', String(Date.now())); } catch (e) {}
    // When the banner first shows and when each Nurro flies, from page start.
    window.__nurroAt = []; window.__cmAt = null;
    new MutationObserver(() => {
      if (window.__cmAt == null && document.querySelector('.nge-cm')) window.__cmAt = performance.now();
    }).observe(document, { childList: true, subtree: true });
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'IMG' && n.style && n.style.zIndex === '99999') window.__nurroAt.push(performance.now()); })
      .observe(document, { childList: true, subtree: true });
  });
  await context.route(/global\.daf-apis\.com|global\.brain-wire-test\.org/, r => r.fulfill(json({})));
  await context.route(/\/auth_info$/, r => r.fulfill(json({ login_url: 'https://global.daf-apis.com/sticky_auth' })));
  await context.route(/minnie\.microns-daf\.com/, r => r.abort());
  const me = { id: 1, email: 't@example.org', name: 'Test Player', permissions_v2: { 'stroeh-mouse-retina': ['view', 'edit'], pinky100: ['view', 'edit'] } };
  await context.route(/sticky_auth\/api\/v1\/user\/me|\/auth\/api\/v1\/user\/(me|cache)|\/auth\/api\/v1\/user\/\d+\/permissions/, r => r.fulfill(json(me)));
  await context.route(/docs\.google\.com/, r => r.fulfill({ status: 200, contentType: 'text/csv', body: 'Segment ID\n' }));
  await context.route(/cloudfunctions\.net|run\.app/, r => {
    let input = {}; try { input = r.request().postDataJSON() || {}; } catch (e) {}
    // Lost Fragments' count: 512 done by everyone.
    if (input.action === 'fragments.list') return r.fulfill(json({ ok: true, data: { mine: [], others: Array.from({ length: opts.fragments || 0 }, (_, i) => 'f' + i) } }));
    if (input.table === 'notifications' && opts.notes) return r.fulfill(json({ status: 200, ok: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.notes.map((n, i) => ({ ...n, send_at: new Date(Date.now() - i * 3600e3).toISOString(), created_at: now() }))) }));
    const rows = input.table === 'users' ? [{ id: 'test-user', display_name: 'Test Player', username: 'testplayer', middleauth_email: 't@example.org' }] : [];
    return r.fulfill(json({ status: 200, ok: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(/pgrst\.object/.test(String(input.accept || '')) ? (rows[0] || null) : rows), data: { invited: true } }));
  });
  const asked = { progress: 0, milestones: 0 };
  await context.route(/supabase\.co/, r => {
    const u = r.request().url();
    if (/\/community_progress\b/.test(u)) { asked.progress++; return r.fulfill(json(opts.progress || PROGRESS)); }
    if (/\/community_milestones\b/.test(u)) { asked.milestones++; return r.fulfill(json(opts.milestones)); }
    return r.fulfill(json([]));
  });
  const page = await context.newPage();
  // Count any new tab (reports 680 and 681: a milestone link opened one).
  context.__opened = 0;
  context.on('page', p => { if (p !== page) { context.__opened++; p.close().catch(() => {}); } });
  return { context, page, asked };
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    // ── 1. A fresh milestone with its banner ──
    {
      const { context, page, asked } = await run(browser, { milestones: [{ track: 'cells', value: 5000, reached_at: now(), banner: true }], notes: [NOTE, OLD_NOTE] });
      await open(context, page);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      check('server tables read', asked.progress > 0 && asked.milestones > 0, asked);
      // Nurro waits for CONGRATS! to finish building in (2.7 s after the banner).
      await page.waitForTimeout(1800);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-building.png` });
      await page.waitForTimeout(1600);
      const b = await banner(page);
      check('banner shows', !!b, b);
      check('CONGRATS! headline', b && b.congrats === 'CONGRATS!', b && b.congrats);
      check('line', b && b.sub === 'Together we just completed 5,000 cells.', b && b.sub);
      check('countdown from the live count', b && b.next === '4,988 to go until 10,000.', b && b.next);
      check('hologram frame drawn', b && b.frame);
      check('centered on the screen', b && Math.abs(b.center - b.vw / 2) <= 2, b && [b.center, b.vw]);
      const fl = await page.evaluate(() => ({ at: window.__cmAt, nurro: window.__nurroAt.map(t => Math.round(t - window.__cmAt)) }));
      check('Nurro not before CONGRATS! is in', fl.at != null && fl.nurro.every(d => d >= 2400), fl);
      check('Nurro flew across after it, once', fl.nurro.filter(d => d >= 2400 && d <= 4500).length === 1, fl);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-banner.png` });
      await page.click('.nge-cm-close');
      await page.waitForTimeout(1000);
      check('X closes it', !(await banner(page)));
      check('remembered as seen', JSON.parse(await page.evaluate(() => localStorage.getItem('nge_community_milestones_seen_v1')) || '{}').cells === 5000);

      // Dataset Stats: the next milestone.
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-dataset-stats', { detail: { panel: true } })));
      await page.waitForTimeout(1500);
      const ds = await page.evaluate(() => { const e = document.querySelector('.nge-dsp-milestone'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; });
      // Edits are nearest their next one here (61% of the way, cells just passed 5,000).
      check('Dataset Stats next milestone', ds === 'Next Pyr milestone: 100,000 edits, everyone together. 38,766 to go.', ds);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-dataset-stats.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // The notification brings it back, quietly.
      const nurroBefore = await page.evaluate(() => window.__nurro);
      await page.evaluate(async () => {
        const pb = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend');
        await pb.loadNotifications();
        document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: {} }));
      });
      await page.waitForTimeout(1500);
      console.log('  notes in store', await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend').notifications.length));
      const card = await page.evaluate(() => { const c = [...document.querySelectorAll('.nge-notif-card')].find(c => /5,000 cells/.test(c.textContent)); return c ? { milestone: c.classList.contains('nge-notif-card--milestone'), text: c.textContent.replace(/\s+/g, ' ').trim() } : null; });
      check('notification card, milestone style', card && card.milestone, card);
      const msCards = await page.evaluate(() => [...document.querySelectorAll('.nge-notif-card')].filter(c => /Together we/.test(c.textContent)).length);
      check('only the newest of a kind is kept', msCards === 1, msCards);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-notification.png` });
      await page.evaluate(() => [...document.querySelectorAll('.nge-notif-card')].find(c => /5,000 cells/.test(c.textContent)).click());
      await page.waitForTimeout(3600);
      const back = await banner(page);
      check('notification brings it back', back && back.sub === 'Together we just completed 5,000 cells.', back);
      check('panel closed behind it', await page.evaluate(() => { const p = document.querySelector('.nge-notif-panel'); return !p || p.offsetParent === null; }));
      check('clicking it plays it, Nurro too', (await page.evaluate(() => window.__nurro)) === nurroBefore + 1, await page.evaluate(() => window.__nurro));
      await page.click('.nge-cm-close');
      await page.waitForTimeout(500);

      // Reload: seen, so no banner.
      await open(context, page);
      await page.waitForTimeout(3000);
      check('not again after reload', !(await banner(page)));
      await context.close();
    }
    // ── 1b. Over 7 days old: waits in the notification, does not play ──
    {
      const { context, page } = await run(browser, { milestones: [{ track: 'cells', value: 5000, reached_at: new Date(Date.now() - 8 * 864e5).toISOString(), banner: true }] });
      // The real table is asked for the last 7 days only; answer what it would.
      await context.route(/\/community_milestones/, r => { const u = decodeURIComponent(r.request().url()); const since = (u.match(/reached_at=gte\.([^&]+)/) || [])[1]; return r.fulfill(json(since && new Date(since) > new Date(Date.now() - 8 * 864e5) ? [] : [{ track: 'cells', value: 5000, reached_at: new Date(Date.now() - 8 * 864e5).toISOString(), banner: true }])); });
      await open(context, page);
      await page.waitForTimeout(5000);
      check('over 7 days old does not play by itself', !(await banner(page)), await banner(page));
      await context.close();
    }
    // ── 1c. Two recent ones: one plays, nothing queues behind it ──
    {
      const { context, page } = await run(browser, { milestones: [
        { track: 'edits', value: 100000, reached_at: now(), banner: true },
        { track: 'cells', value: 5000, reached_at: new Date(Date.now() - 3 * 864e5).toISOString(), banner: true }] });
      await open(context, page);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const first = await banner(page);
      check('the newest plays', first && first.sub === 'Together we just made 100,000 edits.', first && first.sub);
      await page.click('.nge-cm-close');
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      // Read the tables again, as the 20 minute timer does.
      await open(context, page);
      await page.waitForTimeout(4000);
      check('the older one does not queue up after', !(await banner(page)));
      await context.close();
    }
    // ── 2. A milestone inside the week (banner false): notification only ──
    {
      const { context, page } = await run(browser, { milestones: [{ track: 'edits', value: 100000, reached_at: now(), banner: false }] });
      await open(context, page);
      await page.waitForTimeout(5000);
      check('banner false never pops up', !(await banner(page)));
      await context.close();
    }
    // ── 3. Lost Fragments through the same banner ──
    {
      const { context, page } = await run(browser, { milestones: [], fragments: 512 });
      await open(context, page, true);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2600);
      const b = await banner(page);
      check('Lost Fragments 500 banner', b && b.sub === 'Together we just completed 500 Lost Fragments.' && b.next === '410 to go until 1,000.', b);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-fragments.png` });
      await context.close();
    }
    // ── 3b. Quests and Lost Fragments from the server, each with its bell ──
    {
      const note = (id, track, value, words) => ({ ...NOTE, id, title: '🎊 Together we completed ' + words, body: 'Congrats! [See the celebration again](#nge-milestone=' + track + ':' + value + ')' });
      const { context, page } = await run(browser, { milestones: [{ track: 'quests', value: 2500, reached_at: now(), banner: true }],
        notes: [note(990003, 'quests', 2500, '2,500 Quests'), note(990002, 'fragments', 500, '500 Lost Fragments'), NOTE] });
      await open(context, page);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2600);
      const b = await banner(page);
      check('Quests 2,500 banner', b && b.sub === 'Together we just completed 2,500 Quests.' && b.next === '2,490 to go until 5,000.', b);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-quests.png` });
      await page.click('.nge-cm-close');
      await page.evaluate(async () => {
        const pb = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend');
        await pb.loadNotifications();
        document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: {} }));
      });
      await page.waitForTimeout(1500);
      const n = await page.evaluate(() => [...document.querySelectorAll('.nge-notif-card')].filter(c => /Together we/.test(c.textContent)).length);
      check('the newest of each kind stays in the bell', n === 3, n);
      await page.evaluate(() => [...document.querySelectorAll('.nge-notif-card')].find(c => /500 Lost Fragments/.test(c.textContent)).click());
      await page.waitForTimeout(3000);
      const f = await banner(page);
      check('the Lost Fragments bell replays it', f && f.sub === 'Together we just completed 500 Lost Fragments.' && f.next === '410 to go until 1,000.', f);
      await page.click('.nge-cm-close');
      // The champions line in chat throws confetti.
      const lit = () => page.evaluate(() => [...document.querySelectorAll('canvas')].filter(c => /confetti/i.test(c.className)).some(c => { try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; } catch (e) {} return false; }));
      await page.waitForTimeout(9000);
      const before = await lit();
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:champions-cheer')));
      await page.waitForTimeout(700);
      check('champions cheer throws confetti, and nothing was falling before', !before && await lit(), before);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-champions.png` });
      await context.close();
    }
    // ── 4. Phone width ──
    {
      const { context, page } = await run(browser, { milestones: [{ track: 'players', value: 100, reached_at: now(), banner: true }] });
      await page.setViewportSize({ width: 390, height: 800 });
      await open(context, page);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2600);
      const fit = await page.evaluate(() => { const b = document.querySelector('.nge-cm'); if (!b) return null; const r = b.getBoundingClientRect(), c = b.querySelector('.nge-cm-congrats').getBoundingClientRect(); return { l: r.left, r: r.right, cl: c.left, cr: c.right, vw: innerWidth, sub: b.querySelector('.nge-cm-sub').textContent.trim() }; });
      check('fits a phone', fit && fit.l >= 0 && fit.r <= fit.vw && fit.cl >= fit.l && fit.cr <= fit.r, fit);
      check('players line', fit && fit.sub === 'Together we are now 100 players strong.', fit && fit.sub);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-phone.png` });
      await context.close();
    }
    // ── 5. The one-off Pyr so far summary, sent as a test ──
    for (const width of [1400, 390]) {
      const SUM = { id: 990002, title: '🎊 Pyr so far: thank you, everyone', target_type: 'all', target_id: null, image_url: null, thumbnail_url: null,
        body: 'Congrats!\n\n[See the celebration again](#nge-milestone=summary:1)' };
      const { context, page } = await run(browser, { milestones: [{ track: 'summary', value: 1, reached_at: now(), banner: true }], notes: [SUM, NOTE] });
      await page.setViewportSize({ width, height: 800 });
      await open(context, page);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3600);
      const sm = await page.evaluate(() => { const b = document.querySelector('.nge-cm'); if (!b) return null; const r = b.getBoundingClientRect();
        return { sub: b.querySelector('.nge-cm-sofar').textContent.trim(), stats: [...b.querySelectorAll('.nge-cm-stat')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
          note: (b.querySelector('.nge-cm-note') || {}).textContent, bars: b.querySelectorAll('.nge-cm-bar').length, l: r.left, r: r.right, vw: innerWidth,
          over: [...b.querySelectorAll('.nge-cm-stat')].some(e => e.scrollWidth > e.clientWidth + 1) }; });
      check(`summary shows (${width})`, sm && sm.sub === 'So far, together', sm);
      check(`summary numbers (${width})`, sm && sm.stats.join('|') === '5,012cells completed|61,234edits|58players', sm && sm.stats);
      check(`summary says it is a test (${width})`, sm && sm.note === 'Test Celebration. More confetti is coming as we reach new community milestones!' && sm.bars === 0, sm && sm.note);
      check(`summary fits (${width})`, sm && sm.l >= 0 && sm.r <= sm.vw && !sm.over, sm);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-summary-${width}.png` });
      if (width === 1400) {
        await page.click('.nge-cm-close');
        await page.waitForTimeout(800);
        check('summary closes, seen', !(await banner(page)) && JSON.parse(await page.evaluate(() => localStorage.getItem('nge_community_milestones_seen_v1')) || '{}').summary === 1);
        const before = await page.evaluate(() => window.__nurroAt.length);
        await page.evaluate(async () => {
          const pb = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend');
          await pb.loadNotifications();
          document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: {} }));
        });
        await page.waitForTimeout(1500);
        const cards = await page.evaluate(() => [...document.querySelectorAll('.nge-notif-card')].filter(c => /#|Pyr so far|Together we/.test(c.textContent)).map(c => c.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)));
        check('summary notification kept beside the newest of another kind', cards.length === 2 && /Pyr so far/.test(cards[0]), cards);
        await page.evaluate(() => { const c = [...document.querySelectorAll('.nge-notif-card')].find(c => /Pyr so far/.test(c.textContent)); c && c.click(); });
        await page.waitForTimeout(800);
        await page.evaluate(() => { const a = [...document.querySelectorAll('a')].find(a => /nge-milestone=summary/.test(a.getAttribute('href') || '')); a && a.click(); });
        await page.waitForTimeout(3600);
        const again = await page.evaluate(() => { const b = document.querySelector('.nge-cm'); return b ? b.querySelectorAll('.nge-cm-stat').length : 0; });
        check('clicking it plays the summary again, Nurro too', again === 3 && (await page.evaluate(() => window.__nurroAt.length)) === before + 1, again);
      }
      await context.close();
    }
    // ── 6. Quests (reports 680 and 681, Ames 2026-12-04): the banner plays,
    //    its notification is a banner card that plays it again, and no click
    //    opens a new tab or touches the address bar. ──
    {
      const QN = { id: 990003, title: '🎊 Together we completed 2,500 Quests', target_type: 'all', target_id: null, image_url: null, thumbnail_url: null,
        body: 'Congrats! Together we just completed 2,500 Quests. A Pyr community milestone. 2,492 to go until 5,000.\n\n[See the celebration again](#nge-milestone=quests:2500)' };
      const { context, page } = await run(browser, { milestones: [{ track: 'quests', value: 2500, reached_at: now(), banner: true }], notes: [QN],
        progress: [...PROGRESS, { track: 'quests', count: 2557 }] });
      await open(context, page);
      await page.waitForSelector('.nge-cm', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3600);
      const q = await banner(page);
      check('Quests banner plays on arrival', q && q.sub === 'Together we just completed 2,500 Quests.' && q.next === '2,443 to go until 5,000.', q);
      if (q) { await page.click('.nge-cm-close'); await page.waitForTimeout(600); }
      const hash0 = await page.evaluate(() => location.hash);
      await page.evaluate(async () => {
        const pb = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend');
        await pb.loadNotifications();
        document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: {} }));
      });
      await page.waitForTimeout(1500);
      const card = await page.evaluate(() => { const b = document.querySelector('.nge-notif-ms'); if (!b) return null; const r = b.getBoundingClientRect();
        return { congrats: b.querySelector('.nge-notif-ms-congrats').textContent.trim(), line: b.querySelector('.nge-notif-ms-line').textContent.trim(),
          num: b.querySelector('.nge-notif-ms-line b').textContent, play: b.querySelector('.nge-notif-ms-play').textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; });
      check('Quests notification is a banner card', card && card.congrats === 'CONGRATS!' && card.line === 'Together we completed 2,500 Quests' && card.num === '2,500' && card.play === 'Play the celebration', card);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-quests-card.png` });
      const pages0 = context.__opened, nurro0 = await page.evaluate(() => window.__nurroAt.length);
      await page.click('.nge-notif-ms-play');
      await page.waitForTimeout(3600);
      const again = await banner(page);
      check('the banner card plays it again, Nurro too', again && again.sub === 'Together we just completed 2,500 Quests.' && (await page.evaluate(() => window.__nurroAt.length)) === nurro0 + 1, again);
      check('no new tab, address untouched', context.__opened === pages0 && (await page.evaluate(() => location.hash)) === hash0, context.__opened);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cm-quests-again.png` });
      await context.close();
    }
    // ── 7. A track the game does not know yet still plays, in its own words,
    //    and an unknown in-game link in a notification stays in the game. ──
    {
      const ST = { id: 990004, title: '🎊 Together we found 10 stars', target_type: 'all', target_id: null, image_url: null, thumbnail_url: null,
        body: 'Congrats!\n\n[See the celebration again](#nge-milestone=stars:10)' };
      const ODD = { id: 990005, title: 'A note with an in-game link', target_type: 'all', target_id: null, image_url: null, thumbnail_url: null,
        body: 'Try [this](#nge-something-new=1) and [the site](https://example.org/).' };
      const { context, page } = await run(browser, { milestones: [], notes: [ST, ODD] });
      await open(context, page);
      const hash0 = await page.evaluate(() => location.hash);
      await page.evaluate(async () => {
        const pb = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('proofreadingBackend');
        await pb.loadNotifications();
        document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: {} }));
      });
      await page.waitForTimeout(1500);
      await page.click('.nge-notif-ms');
      await page.waitForTimeout(3600);
      const st = await page.evaluate(() => { const b = document.querySelector('.nge-cm'); return b ? { sub: b.querySelector('.nge-cm-sub').textContent.trim(), next: !!b.querySelector('.nge-cm-next') } : null; });
      check('an unknown track plays in its own words, no countdown', st && st.sub === 'Together we found 10 stars.' && !st.next, st);
      if (st) { await page.click('.nge-cm-close'); await page.waitForTimeout(600); }
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('nge:open-notification', { detail: {} })));
      await page.waitForTimeout(1200);
      await page.evaluate(() => { const c = [...document.querySelectorAll('.nge-notif-card')].find(c => /in-game link/.test(c.textContent)); c && c.click(); });
      await page.waitForTimeout(1000);
      const links = await page.evaluate(() => [...document.querySelectorAll('a.nge-notif-link')].map(a => ({ href: a.getAttribute('href'), target: a.getAttribute('target') })));
      check('in-game link has no new-tab target, a site link keeps it', links.some(l => l.href === '#nge-something-new=1' && !l.target) && links.some(l => l.href === 'https://example.org/' && l.target === '_blank'), links);
      const pages0 = context.__opened;
      await page.evaluate(() => { const a = [...document.querySelectorAll('a.nge-notif-link')].find(a => a.getAttribute('href') === '#nge-something-new=1'); a && a.click(); });
      await page.waitForTimeout(1200);
      check('clicking it opens no tab and leaves the address alone', context.__opened === pages0 && (await page.evaluate(() => location.hash)) === hash0, await page.evaluate(() => location.hash.slice(0, 40)));
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r).length;
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
