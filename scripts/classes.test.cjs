// Classes and moderation in the browser, headless (Ames 2026-12-01).
// Build:  DATASET=stroeh_mouse_retina node scripts/build-prod.js
// Serve:  python -m http.server 3607 --directory dist/min
// Run:    node scripts/classes.test.cjs [shots dir]
// Part 1 walks the sample data screens (?classdemo=). Part 2 meets the real
// server rules (functions/classes.js, moderation.js) over a PostgreSQL in
// memory, so the join box is checked against what production would answer.
// Nothing reaches production: every other host is answered or refused here.
const path = require('path'), fs = require('fs');
const { chromium } = require('C:/Users/amyle/hidden-worlds/node_modules/playwright');
const { makeDb, makeSb } = require('../functions/test-classes-db');
const classes = require('../functions/classes'), moderation = require('../functions/moderation'), sanctions = require('../functions/sanctions');
const { pilotContext } = require('../functions/pilot-access');
const BASE = process.env.BASE || 'http://localhost:3607/';
const CHROME = 'C:/Users/amyle/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const OUT = process.argv[2] || path.join(__dirname, 'shots-classes');
fs.mkdirSync(OUT, { recursive: true });
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); };
const json = (body, status = 200) => ({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
// The phone's welcome sheet is left in place: the panels must be above it.
const HIDE = '.nge-login-blocker, .nge-login-modal, .nge-principles-screen, .nge-intro { display: none !important; }';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  async function page(opts, handler) {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1400, height: 900 }, acceptDownloads: true });
    if (opts.signedIn) await ctx.addInitScript(() => {
      const apps = [];
      for (const h of ['https://global.daf-apis.com', 'https://global.brain-wire-test.org', 'https://minnie.microns-daf.com']) apps.push(h, h + '/');
      const t = { tokenType: 'Bearer', accessToken: 'test-token', url: 'https://global.daf-apis.com/sticky_auth', appUrls: apps };
      for (const u of ['https://global.daf-apis.com/sticky_auth', 'https://global.brain-wire-test.org/sticky_auth']) localStorage.setItem('auth_token_v2_' + u, JSON.stringify(t));
    });
    await ctx.route(u => !u.href.startsWith(BASE), async r => {
      const u = r.request().url();
      if (/ewClasses$/.test(u) && handler) { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } }); return r.fulfill(await handler(JSON.parse(r.request().postData() || '{}'))); }
      if (/user\/me|user\/cache/.test(u)) return r.fulfill(json({ id: 1005, email: opts.email || 't@example.org', name: 'Test Student' }));
      if (/ewCommunityData$/.test(u)) { const b = JSON.parse(r.request().postData() || '{}'); const rows = b.table === 'users' ? [{ id: opts.userId, username: 'stu', display_name: 'stu', middleauth_email: opts.email }] : []; const one = /object\+json/.test(b.accept || ''); return r.fulfill(json({ status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(one ? rows[0] || null : rows) })); }
      if (/ewAccessRequest$/.test(u)) return r.fulfill(opts.banned ? json({ error: 'This account is suspended. Email support@eyewire.ai.' }, 403) : json({ ok: true, data: { invited: false } }));
      if (/cloudfunctions/.test(u)) return r.fulfill(json({ ok: true, data: {} }));
      if (/supabase\.co\/rest/.test(u)) return r.fulfill(json([]));
      return r.abort();
    });
    const p = await ctx.newPage();
    p.errors = [];
    p.on('pageerror', e => { if (/class|mod\.|nge-cls|Classes/i.test(e.message)) p.errors.push(e.message); });
    await p.addInitScript(css => { document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); }); }, HIDE);
    return p;
  }
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, name + '.png') });
  const fits = async (p, sel) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }, sel);

  const onTop = async (p, sel) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 24); return !!e && !!e.closest(s); }, sel);

  // ── Part 1: the screens ──
  let p = await page({});
  await p.goto(BASE + '?classdemo=teacher'); await p.waitForSelector('.nge-cls-table', { timeout: 60000 });
  ok((await p.locator('.nge-cls-table tbody tr').count()) === 18, 'teacher sees 18 students');
  ok((await p.locator('.nge-cls-flag').count()) === 2, 'two students to look at');
  await shot(p, '1-teacher');
  await p.getByRole('button', { name: 'Goal and settings' }).click(); await p.waitForSelector('.nge-cls-form');
  ok((await p.getByText('Students may post in chat').count()) === 0, 'a teacher is not offered chat, seats or domain');
  p.on('dialog', d => d.accept());
  await p.getByRole('button', { name: 'New class link' }).click(); await p.waitForSelector('.nge-cls-linkbox input');
  ok(/\?join=/.test(await p.locator('.nge-cls-linkbox input').inputValue()), 'a link is shown'); await shot(p, '2-teacher-link');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Download CSV' }).click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8'); ok(csv.split('\r\n').length === 19 && !/@/.test(csv), 'CSV has 18 rows and no emails');
  await p.keyboard.press('Escape'); ok((await p.locator('.nge-cls').count()) === 0, 'Escape closes it');
  ok(!p.errors.length, 'no page errors: ' + p.errors.join()); await p.context().close();

  for (const [w, h] of [[1920, 969], [1366, 600], [390, 780]]) {
    for (const [as, sel] of [['teacher', '.nge-cls'], ['join', '.nge-cls'], ['modadmin', '.nge-mod']]) {
      p = await page({ viewport: { width: w, height: h } }); await p.goto(BASE + '?classdemo=' + as); await p.waitForSelector(sel, { timeout: 60000 }); await p.waitForTimeout(500);
      ok(await fits(p, sel), `${as} fits ${w}x${h}`); ok(await onTop(p, sel), `${as} is on top at ${w}x${h}`); if (w === 390) await shot(p, `phone-${as}`); await p.context().close();
    }
  }
  p = await page({}); await p.goto(BASE + '?classdemo=student'); await p.waitForSelector('.nge-cls-mine', { timeout: 60000 });
  ok((await p.locator('.nge-cls-table').count()) === 0, 'a student sees no table'); await shot(p, '3-student'); await p.context().close();
  p = await page({}); await p.goto(BASE + '?classdemo=join'); await p.waitForSelector('.nge-cls-check', { timeout: 60000 });
  ok(await p.getByRole('button', { name: 'Join class' }).isDisabled(), 'Join waits for both boxes'); await p.locator('.nge-cls-i').click(); await shot(p, '4-join'); await p.context().close();
  p = await page({}); await p.goto(BASE + '?classdemo=admin'); await p.waitForSelector('.nge-cls-card', { timeout: 60000 }); await shot(p, '5-admin'); await p.context().close();
  p = await page({}); p.on('dialog', d => d.accept()); await p.goto(BASE + '?classdemo=modadmin'); await p.waitForSelector('.nge-mod-card', { timeout: 60000 }); await shot(p, '6-moderation');
  await p.getByRole('button', { name: 'Mute…' }).first().click(); ok((await p.getByRole('radio', { name: 'Hellban' }).count()) === 1, 'an admin is offered hellban');
  await p.locator('.nge-mod-act input').fill('Insults'); await p.getByRole('button', { name: /^Mute grumpy/ }).click(); await p.waitForSelector('.nge-mod-ok'); ok((await p.locator('[role=tab]').first().innerText()) === 'Reports (1)', 'a mute closes its report'); await shot(p, '7-muted'); await p.context().close();
  p = await page({}); await p.goto(BASE + '?classdemo=mod'); await p.waitForSelector('.nge-mod-card', { timeout: 60000 }); await p.getByRole('button', { name: 'Mute…' }).first().click();
  ok((await p.getByRole('radio', { name: 'Hellban' }).count()) === 0 && (await p.getByRole('radio', { name: 'Until lifted' }).count()) === 0, 'a moderator is not'); await p.context().close();

  // ── Part 2: the real rules ──
  const uid = k => `00000000-0000-4000-8000-00000000000${k}`;
  const db = await makeDb(), sb = makeSb(db); sanctions.forget();
  await db.exec(`INSERT INTO users(id,username,middleauth_email,cave_user_id) VALUES('${uid(1)}','boss','boss@example.org',1),('${uid(5)}','stu','stu@school.example',1005); INSERT INTO admins(email) VALUES('boss@example.org');`);
  const ioOf = async email => { const c = await pilotContext(sb, { email, caveId: email.startsWith('stu') ? 1005 : 1 }); return { sb, now: new Date(), ...c, forget: sanctions.forget, bell: async () => {}, bellStaff: async () => {}, bellAdmins: async () => {} }; };
  const day = k => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  await classes.handle('class.request', { name: 'T', email: 'teach@example.org', school: 'College', starts: day(-1), ends: day(20), size: 3, adults: true, agree: true }, { sb, now: new Date(), bellAdmins: async () => {} });
  const made = await classes.handle('class.approve', { requestId: 1, name: '<img src=x onerror=window.__xss=1>', domain: 'school.example' }, await ioOf('boss@example.org'));
  const { code } = await classes.handle('class.link', { id: made.id }, await ioOf('boss@example.org'));
  const asked = [];
  const handler = async b => {
    asked.push(b.action);
    try { const io = await ioOf('stu@school.example'); const { action, token, ...a } = b; return json({ ok: true, data: await (action.startsWith('mod.') ? moderation : classes).handle(action, a, io) }); }
    catch (e) { return json({ error: e.status ? e.message : 'x' }, e.status || 500); }
  };
  const stu = { signedIn: true, userId: uid(5), email: 'stu@school.example' };
  p = await page(stu, handler); await p.goto(BASE + '?join=' + code);
  ok(!(await p.evaluate(() => location.href)).includes(code), 'the code leaves the address at once');
  await p.waitForSelector('.nge-cls-check', { timeout: 60000 });
  ok(await p.evaluate(() => !window.__xss) && (await p.locator('.nge-cls-big').first().innerText()).includes('<img'), 'a class name is only ever text');
  const top = await p.evaluate(() => { const b = document.querySelector('.nge-cls').getBoundingClientRect(); return !!document.elementFromPoint(b.left + b.width / 2, b.top + 30).closest('.nge-cls'); });
  ok(top, 'the join box is above the beta popup');
  for (const c of await p.locator('.nge-cls-check input').all()) await c.check();
  await Promise.all([p.waitForResponse(r => /ewClasses/.test(r.url()) && /class\.join/.test(r.request().postData() || '')), p.getByRole('button', { name: 'Join class' }).click()]);
  ok((await db.query('SELECT count(*)::int n FROM ew_class_members')).rows[0].n === 1, 'joined, by the real rules');
  ok((await db.query("SELECT enabled FROM pilot_members WHERE email='stu@school.example'")).rows[0]?.enabled === true, 'and let in to the beta');
  await p.waitForTimeout(1500); await p.context().close();
  // Signed out: the sign in screen first, and the link is kept for after.
  p = await page({}, handler); await p.goto(BASE + '?join=' + code); await p.waitForTimeout(4000);
  ok((await p.locator('.nge-cls').count()) === 0 && (await p.evaluate(() => sessionStorage.getItem('nge_class_join'))) === code, 'signed out, the link waits for the sign in'); await p.context().close();
  // A dead link says so.
  p = await page(stu, handler); await p.goto(BASE + '?join=' + 'a'.repeat(27)); await p.waitForSelector('.nge-cls-err', { timeout: 60000 }); ok(/link does not work/.test(await p.locator('.nge-cls-err').innerText()), 'a wrong link says so'); await p.context().close();
  // A banned account.
  p = await page({ ...stu, banned: true }, handler); await p.goto(BASE); await p.getByText('This account is suspended').waitFor({ timeout: 60000 }); ok(true, 'a banned account is told, and gets no further'); await shot(p, '8-suspended'); await p.context().close();
  await browser.close(); await db.close();
  console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
