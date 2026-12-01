// Classes and moderation (Ames 2026-12-01): "students may be adept at
// cybersecurity". Most of these are attempts to break in. Real SQL on an
// in-memory PostgreSQL, real server rules, no network.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {makeDb, makeSb} = require('./test-classes-db');
const classes = require('./classes'), moderation = require('./moderation'), sanctions = require('./sanctions'), voice = require('./voice');
const {pilotContext, requirePilot} = require('./pilot-access');

const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PEOPLE = {admin: 1, mod: 2, mod2: 3, teacher: 4, stu: 5, stu2: 6, troll: 7, other: 8, admin2: 9};
const mail = k => (k.startsWith('stu') ? `${k}@school.example` : `${k}@example.org`);
async function world() {
  sanctions.forget(); classes.clearPages();
  const db = await makeDb(), sb = makeSb(db);
  for (const [k, n] of Object.entries(PEOPLE)) await db.query('INSERT INTO users(id,username,middleauth_email,cave_user_id) VALUES($1,$2,$3,$4)', [uid(n), k, mail(k), 1000 + n]);
  await db.exec(`INSERT INTO admins(email) VALUES('admin@example.org'),('admin2@example.org');
    INSERT INTO pilot_members(email) VALUES('mod@example.org'),('mod2@example.org'),('troll@example.org'),('other@example.org');`);
  const bells = [];
  const who = k => ({email: mail(k), caveId: 1000 + PEOPLE[k]});
  const as = async k => {
    const ctx = await pilotContext(sb, who(k));
    return {sb, now: new Date(), who: ctx.who, me: ctx.me, isAdmin: ctx.isAdmin, mute: ctx.mute, hell: ctx.hell, isPilot: ctx.isPilot, forget: sanctions.forget,
      bell: async (ids, n) => { for (const id of ids) bells.push({to: id, ...n}); }, bellStaff: async (ids, n) => { bells.push({to: [...ids, 'admins'], ...n}); }, bellAdmins: async n => { bells.push({to: 'admins', ...n}); }};
  };
  const mod = async (k, action, args = {}) => moderation.handle('mod.' + action, args, await as(k));
  const cls = async (k, action, args = {}) => classes.handle('class.' + action, args, await as(k));
  return {db, sb, as, mod, cls, bells, who, close: () => db.close()};
}
const no = (p, re, status) => assert.rejects(p, e => (re ? re.test(e.message) : true) && (!status || e.status === status));
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function approved(w, over = {}) {
  await classes.handle('class.request', {name: 'Test Teacher', email: mail('teacher'), school: 'Example College', starts: inDays(-3), ends: inDays(40), size: 2, adults: true, agree: true}, {sb: w.sb, now: new Date(), bellAdmins: async () => {}});
  const {requests} = await w.cls('admin', 'admin');
  return w.cls('admin', 'approve', {requestId: requests[0].id, name: 'Test Class', domain: 'school.example', ...over});
}
const JOIN = {adult: true, agree: true};

test('the browser key reaches none of it', async () => {
  const w = await world();
  for (const role of ['anon', 'authenticated']) {
    await w.db.exec(`SET ROLE ${role}`);
    for (const t of ['ew_moderators', 'ew_sanctions', 'ew_mod_log', 'ew_chat_reports', 'ew_chat_shadow', 'ew_classes', 'ew_class_members', 'ew_class_requests', 'ew_class_log', 'ew_class_hidden'])
      await assert.rejects(w.db.query(`SELECT * FROM ${t}`), /permission denied/, t);
    for (const f of [`ew_mod_role('${uid(1)}')`, 'ew_active_sanctions()', `ew_sanction('${uid(1)}','${uid(7)}','ban',null,'because')`, `ew_set_moderator('${uid(1)}','${uid(7)}',true)`,
      `ew_lift('${uid(1)}',1,'')`, `ew_remove_message('${uid(1)}','${uid(7)}','')`, `ew_report_message('${uid(1)}','${uid(7)}','bad')`, `ew_class_join('${uid(5)}','a','b','c','d')`, `ew_class_page('${uid(5)}')`, 'ew_class_purge()', `ew_is_sanctioned('${uid(1)}')`, `ew_close_report('${uid(1)}','${uid(1)}')`])
      await assert.rejects(w.db.query(`SELECT * FROM ${f}`), /permission denied/, f);
    await w.db.exec('RESET ROLE');
  }
  await w.close();
});

test('the server key itself cannot forge a sanction, a moderator or the log', async () => {
  const w = await world();
  await w.mod('admin', 'sanction', {userId: uid(7), kind: 'mute', minutes: 60, reason: 'spam'});
  await w.db.exec('SET ROLE service_role');
  for (const q of [`INSERT INTO ew_moderators(user_id) VALUES('${uid(7)}')`, `UPDATE ew_sanctions SET lifted_at=now()`, `DELETE FROM ew_mod_log`, `UPDATE ew_mod_log SET action='x'`, `TRUNCATE ew_mod_log`])
    await assert.rejects(w.db.query(q), /permission denied/, q);
  await w.db.exec('RESET ROLE');
  await assert.rejects(w.db.query('DELETE FROM ew_mod_log'), /append only/);
  await w.close();
});

test('a player cannot moderate, and cannot make themself a moderator', async () => {
  const w = await world();
  for (const [a, args] of [['board'], ['find', {q: 'ad'}], ['sanction', {userId: uid(8), kind: 'mute', minutes: 5, reason: 'why not'}], ['appoint', {userId: uid(7), on: true}], ['lift', {id: 1}], ['remove', {messageId: uid(1)}], ['closeReport', {messageId: uid(1)}]])
    await no(w.mod('troll', a, args), /Moderators only/, 403);
  // Sending a role, an id or an admin flag along changes nothing.
  await no(w.mod('troll', 'sanction', {userId: uid(8), kind: 'mute', minutes: 5, reason: 'why not', isAdmin: true, role: 'admin', me: {id: uid(1)}, p_actor: uid(1)}), /Moderators only/, 403);
  await no(w.mod('mod', 'appoint', {userId: uid(2), on: true}), /Moderators only/, 403);
  await w.close();
});

test('moderators: mute only, 7 days at most, never staff, and it is logged', async () => {
  const w = await world();
  await w.mod('admin', 'appoint', {userId: uid(2), on: true}); await w.mod('admin', 'appoint', {userId: uid(3), on: true});
  await no(w.mod('mod', 'appoint', {userId: uid(8), on: true}), /Admins only/, 403);
  for (const kind of ['ban', 'hellban']) await no(w.mod('mod', 'sanction', {userId: uid(7), kind, minutes: 5, reason: 'spam'}), /Only an admin/, 403);
  await no(w.mod('mod', 'sanction', {userId: uid(7), kind: 'mute', minutes: null, reason: 'spam'}), /7 days/, 403);
  await no(w.mod('mod', 'sanction', {userId: uid(7), kind: 'mute', minutes: 10081, reason: 'spam'}), /7 days/, 403);
  await no(w.mod('mod', 'sanction', {userId: uid(1), kind: 'mute', minutes: 5, reason: 'spam'}), /Admins cannot/, 403);
  await no(w.mod('mod', 'sanction', {userId: uid(3), kind: 'mute', minutes: 5, reason: 'spam'}), /another moderator/, 403);
  await no(w.mod('mod', 'sanction', {userId: uid(2), kind: 'mute', minutes: 5, reason: 'spam'}), /yourself/);
  await no(w.mod('mod', 'sanction', {userId: uid(7), kind: 'mute', minutes: 5, reason: '  '}), /reason/);
  for (const m of ['5', 1e9, -1, 0, 1.5, {}, NaN]) await no(w.mod('mod', 'sanction', {userId: uid(7), kind: 'mute', minutes: m, reason: 'spam'}));
  await no(w.mod('admin', 'sanction', {userId: "x' OR 1=1", kind: 'mute', minutes: 5, reason: 'spam'}), /Unknown player/, 400);
  const out = await w.mod('mod', 'sanction', {userId: uid(7), kind: 'mute', minutes: 60, reason: 'spam [x](http://bad.example)'});
  assert.equal(out.role, 'moderator');
  assert.ok(w.bells.some(b => b.to === uid(7) && /muted/.test(b.title) && /\\\[x\\\]/.test(b.body)), 'the reason cannot be a link');
  assert.ok(w.bells.some(b => Array.isArray(b.to) && b.to.includes('admins')), 'admins hear of it');
  // An admin's mute is out of a moderator's hands.
  await w.mod('admin', 'sanction', {userId: uid(7), kind: 'mute', minutes: null, reason: 'trolling'});
  await no(w.mod('mod', 'sanction', {userId: uid(7), kind: 'mute', minutes: 1, reason: 'shorten'}), /already muted/, 403);
  const s = (await w.mod('mod', 'board')).active.find(x => x.user_id === uid(7));
  await no(w.mod('mod', 'lift', {id: s.id}), /Only an admin/, 403);
  assert.equal((await w.db.query("SELECT count(*)::int n FROM ew_sanctions WHERE lifted_at IS NULL")).rows[0].n, 1);
  // Twenty a day.
  for (let i = 100; i < 120; i++) await w.db.query('INSERT INTO users(id,username,middleauth_email) VALUES($1,$2,$3)', [uid(i), 'p' + i, `p${i}@x.example`]);
  for (let i = 100; i < 119; i++) await w.mod('mod', 'sanction', {userId: uid(i), kind: 'mute', minutes: 5, reason: 'spam'});
  await no(w.mod('mod', 'sanction', {userId: uid(119), kind: 'mute', minutes: 5, reason: 'spam'}), /20 mutes/, 403);
  await no(w.mod('admin', 'sanction', {userId: uid(9), kind: 'ban', minutes: null, reason: 'coup'}), /Admins cannot/, 403);
  await w.close();
});

test('a mute cannot be walked around: new profile, new email, other functions', async () => {
  const w = await world();
  await w.mod('admin', 'sanction', {userId: uid(7), kind: 'mute', minutes: 60, reason: 'spam'});
  assert.ok((await w.as('troll')).mute);
  // Same account, profile deleted and made again.
  await w.db.query('DELETE FROM users WHERE id=$1', [uid(7)]);
  await w.db.query("INSERT INTO users(id,username,middleauth_email,cave_user_id) VALUES($1,'fresh','troll@example.org',1007)", [uid(70)]);
  sanctions.forget();
  assert.ok((await w.as('troll')).mute, 'by email');
  // Same CAVE account, email changed and in capitals.
  assert.ok((await pilotContext(w.sb, {email: 'renamed@example.org', caveId: 1007})).mute, 'by CAVE id');
  assert.ok((await pilotContext(w.sb, {email: 'troll@example.org', caveId: 5555})).mute, 'by email');
  // It ends by itself.
  await w.db.exec("UPDATE ew_sanctions SET until = now() - interval '1 second'"); sanctions.forget();
  assert.equal((await w.as('troll')).mute, null);
  await w.close();
});

test('what a muted player may write is a short list, and nothing else', () => {
  const w = (table, method, body) => voice.quietWrite({table, method, body});
  for (const [t, m, b] of [['chat_messages', 'POST', {text: 'hi'}], ['chat_messages', 'PATCH', {text: 'hi'}], ['chat_reactions', 'POST', {emoji: '🔥'}], ['help_requests', 'POST', {note: 'x'}], ['help_responses', 'POST', {note: 'x'}],
    ['issue_tags', 'POST', {note: 'x'}], ['segment_tags', 'POST', {tag: 'x'}], ['activity_feed', 'POST', {action: 'x'}], ['users', 'PATCH', {username: 'rude'}], ['users', 'PATCH', {bio: 'rude'}], ['users', 'PATCH', [{total_edits: 1}, {display_name: 'rude'}]],
    ['users', 'PATCH', {avatar_json: {}}], ['working_links', 'POST', {title: 'x', is_public: true}], ['working_links', 'POST', [{title: 'x'}, {title: 'y', shared_group_id: 3}]], ['working_links', 'PATCH', {title: 'rude'}], ['blog_posts', 'POST', {}], ['something_new', 'POST', {}]])
    assert.equal(w(t, m, b), false, `${m} ${t}`);
  for (const [t, m, b] of [['edit_log', 'POST', {}], ['user_settings', 'POST', {}], ['tutorial_completions', 'POST', {}], ['site_issues', 'POST', {}], ['working_links', 'POST', {title: 'mine'}], ['users', 'PATCH', {tutorial_1_step: 2}], ['chat_messages', 'DELETE'], ['chat_messages', 'GET']])
    assert.equal(w(t, m, b), true, `${m} ${t}`);
  for (const a of ['team.say', 'team.create', 'notification.helpReply', 'chat.pin', 'chat.achievement', 'todo.comment', 'x.activity.log', 'activity.log.x', 'anything']) assert.equal(voice.quietAction(a), false, a);
  for (const a of ['activity.log', 'pilot.task', 'outbox.add', 'fragments.submit', 'notification.self']) assert.equal(voice.quietAction(a), true, a);
});

test('a ban closes every server function at once, and lifting opens them', async () => {
  const w = await world();
  await w.mod('admin', 'appoint', {userId: uid(7), on: true});
  await w.mod('admin', 'sanction', {userId: uid(7), kind: 'ban', minutes: null, reason: 'hacking'});
  await no(w.as('troll'), /suspended/, 403);
  await no(pilotContext(w.sb, {email: 'new@example.org', caveId: 1007}), /suspended/, 403);
  assert.equal((await w.db.query('SELECT count(*)::int n FROM ew_moderators')).rows[0].n, 0, 'and no longer a moderator');
  assert.ok(!w.bells.some(b => b.to === uid(7) && /ban/i.test(b.title)));
  const s = (await w.mod('admin', 'board')).active[0];
  await w.mod('admin', 'lift', {id: s.id, note: 'sorry'});
  assert.equal((await w.as('troll')).isPilot, true);
  await w.close();
});

test('a hellbanned player is told nothing, and other players see nothing', async () => {
  const w = await world();
  await w.mod('admin', 'sanction', {userId: uid(7), kind: 'hellban', minutes: null, reason: 'troll'});
  const me = await w.mod('troll', 'me');
  assert.deepEqual(me, {role: 'none', mute: null});
  assert.ok(!w.bells.some(b => b.to === uid(7)));
  assert.deepEqual(await w.mod('troll', 'report', {messageId: uid(1), reason: 'false report'}), {reported: true});
  assert.equal((await w.db.query('SELECT count(*)::int n FROM ew_chat_reports')).rows[0].n, 0);
  await w.sb('ew_chat_shadow', {method: 'POST', body: JSON.stringify({user_id: uid(7), name: 'troll', text: 'rude'})});
  assert.equal((await w.db.query('SELECT count(*)::int n FROM chat_messages')).rows[0].n, 0);
  const q = new URLSearchParams('order=created_at.desc&limit=2');
  const real = [{id: 'a', created_at: '2026-12-01T10:00:00Z'}, {id: 'b', created_at: '2026-12-01T08:00:00Z'}];
  assert.deepEqual(JSON.parse(voice.mergeShadow(JSON.stringify(real), [{id: 'c', created_at: '2026-12-01T09:00:00Z'}], q)).map(r => r.id), ['a', 'c']);
  const e = voice.echo({table: 'help_requests', method: 'POST', body: {note: 'x'}}, {id: uid(7)});
  assert.equal(e.status, 201); assert.match(JSON.parse(e.body)[0].id, /^[0-9a-f-]{36}$/);
  // A moderator sees mutes only, so a hellban does not leak through one.
  await w.mod('admin', 'appoint', {userId: uid(2), on: true});
  assert.deepEqual((await w.mod('mod', 'board')).active, []);
  await w.close();
});

test('a muted moderator has no powers; a message can be reported, removed and put back', async () => {
  const w = await world();
  await w.mod('admin', 'appoint', {userId: uid(2), on: true});
  const put = async (u, name, rank = 'player') => (await w.db.query('INSERT INTO chat_messages(user_id,name,rank,text) VALUES($1,$2,$3,$4) RETURNING id', [u, name, rank, 'rude words'])).rows[0].id;
  const bad = await put(uid(7), 'troll'), boss = await put(uid(1), 'admin', 'admin');
  await w.mod('other', 'report', {messageId: bad, reason: 'insults'}); await w.mod('other', 'report', {messageId: bad, reason: 'again'});
  const card = (await w.mod('mod', 'board')).reports;
  assert.equal(card.length, 1); assert.deepEqual(card[0].reasons, ['insults']); assert.ok(!JSON.stringify(card).includes(uid(8)), 'never who reported');
  await no(w.mod('mod', 'remove', {messageId: boss, reason: 'x'}), /Only an admin/, 403);
  await w.mod('mod', 'remove', {messageId: bad, reason: 'insults'});
  assert.equal((await w.db.query("SELECT detail->'message'->>'text' t FROM ew_mod_log WHERE action='remove'")).rows[0].t, 'rude words');
  assert.equal((await w.mod('mod', 'board')).reports.length, 0);
  for (let i = 0; i < 12; i++) { const id = await put(uid(7), 'troll'); if (i < 9) await w.mod('other', 'report', {messageId: id, reason: 'spam'}); else await no(w.mod('other', 'report', {messageId: id, reason: 'spam'}), /10 reports/); }
  await w.mod('admin', 'sanction', {userId: uid(2), kind: 'mute', minutes: 10, reason: 'power trip'});
  await no(w.mod('mod', 'sanction', {userId: uid(8), kind: 'mute', minutes: 5, reason: 'revenge'}), /Moderators only/, 403);
  await no(w.mod('mod', 'lift', {id: 1}), /Moderators only/, 403);
  await w.close();
});

test('the server fails closed when it cannot read the list, and open only before the SQL is run', async () => {
  sanctions.forget();
  await assert.rejects(sanctions.activeSanctions(async () => { throw new Error('supabase 500'); }), e => e.status === 503);
  sanctions.forget();
  assert.deepEqual(await sanctions.activeSanctions(async () => { throw new Error('supabase 404'); }), []);
  sanctions.forget();
  const row = {kind: 'ban', email: 'x@example.org', user_id: null, cave_id: null, until: null};
  const t = Date.now();
  await sanctions.activeSanctions(async () => [row], t);
  assert.deepEqual(await sanctions.activeSanctions(async () => { throw new Error('supabase 500'); }, t + 60000), [row], 'a fresh copy still stands');
  sanctions.forget();
});

test('the teacher form: junk is refused, one open request an email, nothing private in the bell', async () => {
  const w = await world(), bells = [];
  const io = {sb: w.sb, now: new Date(), bellAdmins: async n => bells.push(n)};
  const good = {name: 'Test Teacher', email: 'T@Example.org', school: 'Example College', starts: inDays(5), ends: inDays(60), size: 18, adults: true, agree: true};
  for (const over of [{name: '<script>'}, {name: ''}, {email: 'x'}, {email: 'a@b.c,d@e.f'}, {school: '=cmd()'}, {size: 0}, {size: 5000}, {size: '1; drop'}, {adults: 'true'}, {adults: false}, {agree: false}, {starts: '2026-02-31'}, {ends: inDays(-1)}, {ends: inDays(400)}, {starts: inDays(70)}])
    await no(classes.handle('class.request', {...good, ...over}, io), null, 400);
  assert.deepEqual(await classes.handle('class.request', {...good, website: 'spam'}, io), {requested: true});
  assert.equal((await w.db.query('SELECT count(*)::int n FROM ew_class_requests')).rows[0].n, 0);
  await classes.handle('class.request', good, io); await classes.handle('class.request', good, io);
  assert.equal((await w.db.query('SELECT count(*)::int n FROM ew_class_requests')).rows[0].n, 1);
  assert.equal(bells.length, 1); assert.ok(!/Teacher|Example|@/.test(bells[0].body));
  await no(w.cls('teacher', 'admin'), /Admins only/, 403); await no(w.cls('stu', 'approve', {requestId: 1, name: 'Mine'}), /Admins only/, 403);
  await w.close();
});

test('joining: the link, the seats, the school, and everything that should not work', async () => {
  const w = await world(), c = await approved(w);
  const {code} = await w.cls('teacher', 'link', {id: c.id});
  assert.match(code, /^[A-Za-z0-9_-]{27}$/);
  assert.ok(!JSON.stringify((await w.db.query('SELECT * FROM ew_classes')).rows).includes(code), 'only a hash is kept');
  for (const bad of ['', 'x', code.slice(0, 26), code + 'a', code.toLowerCase() + '', "' OR '1'='1", {}, null, 'a'.repeat(27), classes.hashOf(code)]) if (bad !== code) await no(w.cls('stu', 'join', {code: bad, ...JOIN}), /link does not work/);
  await no(w.cls('stu', 'join', {code, adult: false, agree: true}), /18/, 400); await no(w.cls('stu', 'join', {code, adult: 'yes', agree: 1}), null, 400);
  await no(w.cls('other', 'join', {code, ...JOIN}), /school account/, 403);   // not at the school
  // A look-alike ending, or the school's name inside another address.
  for (const e of ['x@evilschool.example', 'x@school.example.evil.org', 'x@sub.school.example', 'x@y@school.example.org']) {
    await w.db.query('INSERT INTO users(username,middleauth_email) VALUES($1,$2)', ['l' + e.length, e]);
    const ctx = await pilotContext(w.sb, {email: e, caveId: 99});
    await no(classes.handle('class.join', {code, ...JOIN}, {sb: w.sb, now: new Date(), who: ctx.who, me: ctx.me}), /school account/, 403);
  }
  // Saying you are someone else.
  const io = await w.as('stu2'); io.who = w.who('stu');
  await no(classes.handle('class.join', {code, ...JOIN}, io), /Sign in again/, 403);
  await w.cls('stu', 'join', {code, ...JOIN});
  assert.equal((await w.db.query("SELECT enabled FROM pilot_members WHERE email='stu@school.example'")).rows[0].enabled, true);
  assert.equal((await w.as('stu')).isAdmin, false);
  // Two seats: the last one cannot be taken twice, and leaving frees none.
  for (const k of ['s3', 's4']) await w.db.query('INSERT INTO users(username,middleauth_email) VALUES($1,$2)', [k, k + '@school.example']);
  const j = k => (async () => { const ctx = await pilotContext(w.sb, {email: k + '@school.example', caveId: null}); return classes.handle('class.join', {code, ...JOIN}, {sb: w.sb, now: new Date(), who: ctx.who, me: ctx.me}); })();
  const both = await Promise.allSettled([j('s3'), j('s4')]);
  assert.equal(both.filter(r => r.status === 'fulfilled').length, 1);
  await w.cls('stu', 'leave', {id: c.id});
  await no(w.cls('stu2', 'join', {code, ...JOIN}), /full/);
  await w.cls('stu', 'join', {code, ...JOIN});                                // back to their own seat
  await w.cls('teacher', 'remove', {id: c.id, userId: uid(5)});
  await no(w.cls('stu', 'join', {code, ...JOIN}), /taken you out/, 403);
  await w.cls('teacher', 'restore', {id: c.id, userId: uid(5)});
  // A new link stops the old one; a closed class has none.
  const next = (await w.cls('teacher', 'link', {id: c.id})).code;
  await no(w.cls('stu2', 'preview', {code}), /link does not work/, 404);
  assert.equal((await w.cls('stu2', 'preview', {code: next})).name, 'Test Class');
  await w.cls('teacher', 'close', {id: c.id});
  await no(w.cls('stu2', 'join', {code: next, ...JOIN}), /link does not work/, 403);
  await w.close();
});

test('a link never undoes a ban, a mute or a pause', async () => {
  const w = await world(), c = await approved(w), {code} = await w.cls('teacher', 'link', {id: c.id});
  await w.mod('admin', 'sanction', {userId: uid(5), kind: 'ban', minutes: null, reason: 'hacking'});
  await no(w.cls('stu', 'join', {code, ...JOIN}), /suspended/, 403);
  // Even called straight past the server's own check.
  await assert.rejects(w.sb('rpc/ew_class_join', {method: 'POST', body: JSON.stringify({p_user: uid(5), p_email: mail('stu'), p_cave: '1005', p_hash: classes.hashOf(code), p_version: 'x'})}), /cannot join/);
  // Their other school address, same CAVE account.
  await assert.rejects(w.sb('rpc/ew_class_join', {method: 'POST', body: JSON.stringify({p_user: uid(6), p_email: mail('stu2'), p_cave: '1005', p_hash: classes.hashOf(code), p_version: 'x'})}), /cannot join/);
  await w.db.query("INSERT INTO pilot_members(email,enabled) VALUES('stu2@school.example',false)");
  await no(w.cls('stu2', 'join', {code, ...JOIN}), /cannot join/, 403);
  assert.equal((await w.db.query("SELECT enabled FROM pilot_members WHERE email='stu2@school.example'")).rows[0].enabled, false);
  await w.close();
});

test('the class page: who sees what', async () => {
  const w = await world(), c = await approved(w), {code} = await w.cls('teacher', 'link', {id: c.id});
  await w.cls('stu', 'join', {code, ...JOIN}); await w.cls('stu2', 'join', {code, ...JOIN});
  await w.db.exec(`INSERT INTO sandbox_match_scores VALUES('${uid(5)}',1,50,60,now()),('${uid(5)}',2,10,12,now()),('${uid(6)}',1,5,5,now()),('${uid(6)}',2,5,5,now()),('${uid(6)}',3,5,5,now());
    INSERT INTO tutorial_completions(user_id,tutorial) VALUES('${uid(5)}',1),('${uid(5)}',3),('${uid(5)}',3),('${uid(6)}',1);
    INSERT INTO tutorial_step_events(user_id,tutorial,step,seconds) VALUES('${uid(5)}',1,1,400);
    INSERT INTO edit_log(user_id,operation,metadata,timestamp) SELECT '${uid(5)}','merge','{"verified":true}',now()-g*interval '1 hour' FROM generate_series(1,3) g;
    INSERT INTO edit_log(user_id,operation,metadata,timestamp) VALUES('${uid(5)}','merge','{"verified":true}',now()-interval '90 days'),('${uid(5)}','split','{"verified":false}',now());
    INSERT INTO edit_log(user_id,operation,metadata,timestamp) SELECT '${uid(6)}',CASE g%2 WHEN 0 THEN 'merge' ELSE 'split' END,'{"verified":true}',now()-g*interval '1 second' FROM generate_series(1,30) g;`);
  const page = await w.cls('teacher', 'page', {id: c.id});
  const a = page.students.find(s => s.user_id === uid(5)), b = page.students.find(s => s.user_id === uid(6));
  assert.deepEqual([a.tutorials, a.cells_ok, a.cells_tried, a.best_match, a.verified_edits, a.other_edits], [2, 1, 2, 60, 3, 1]);
  assert.deepEqual(a.flags, []); assert.deepEqual([...b.flags].sort(), ['back_and_forth', 'fast', 'low_match', 'quick_tutorials']);
  assert.ok(!/@/.test(JSON.stringify(page.students)), 'no emails');
  const mine = await w.cls('stu', 'page', {id: c.id});
  assert.equal(mine.students, undefined); assert.equal(mine.ranking, null); assert.equal(mine.mine.name, 'stu');
  assert.ok(!JSON.stringify(mine).includes('stu2') && !/flag|seats|joinUntil|domain/.test(JSON.stringify(mine)));
  for (const k of ['other', 'troll', 'mod']) await no(w.cls(k, 'page', {id: c.id}), /no class here/, 404);
  await no(w.cls('other', 'page', {id: uid(999)}), /no class here/, 404);          // the same answer
  for (const a of ['update', 'link', 'stopLink', 'remove', 'restore', 'close', 'delete']) await no(w.cls('stu', a, {id: c.id, userId: uid(6), name: 'Test Class', fields: {cells: 0}}), /no class here/, 404);
  await no(w.cls('teacher', 'leave', {id: c.id}), /no class here/, 404);
  // A teacher sets goals; only an admin opens chat, seats or the school check.
  const u = await w.cls('teacher', 'update', {id: c.id, fields: {cells: 1, tutorials: 2, chat: true, seats: 300, domain: 'gmail.com', ranking: true, status: 'open', teacher_email: 'x@y.z', note: '<img onerror=x>‮'}});
  assert.deepEqual([u.goal.cells, u.chat, u.seats, u.domain, u.ranking], [1, false, 2, 'school.example', true]);
  await no(w.cls('admin', 'update', {id: c.id, fields: {domain: 'gmail.com'}}), /Anyone/, 400);
  const r = await w.cls('stu', 'page', {id: c.id});
  assert.deepEqual(r.ranking.map(x => Object.keys(x).join()), ['name,cells', 'name,cells']); assert.equal(r.mine.met, true);
  // Another teacher's class.
  await w.db.exec(`UPDATE ew_classes SET teacher_email='someone@else.example'`);
  await no(w.cls('teacher', 'page', {id: c.id}), /no class here/, 404);
  await w.close();
});

test('students are off the boards and out of chat until it is opened; the list is deleted on time', async () => {
  const w = await world(), c = await approved(w), {code} = await w.cls('teacher', 'link', {id: c.id});
  await w.cls('stu', 'join', {code, ...JOIN});
  const hidden = async () => (await w.db.query('SELECT user_id FROM ew_class_hidden')).rows.map(r => r.user_id);
  assert.deepEqual(await hidden(), [uid(5)]);
  assert.equal(await classes.chatOff(w.sb, {id: uid(5)}), true); assert.equal(await classes.chatOff(w.sb, {id: uid(8)}), false);
  await w.cls('admin', 'update', {id: c.id, fields: {chat: true}});
  assert.equal(await classes.chatOff(w.sb, {id: uid(5)}), false);
  // Playing for months before: keeps their place.
  await w.db.exec(`INSERT INTO edit_log(user_id,operation,timestamp) VALUES('${uid(5)}','merge',now()-interval '60 days')`);
  assert.deepEqual(await hidden(), []);
  await w.db.exec(`UPDATE ew_classes SET starts_on=starts_on-100, ends_on=current_date-32; UPDATE ew_class_requests SET starts_on=starts_on-100, ends_on=current_date-32`);
  await w.sb('rpc/ew_class_purge', {method: 'POST', body: '{}'});
  for (const t of ['ew_classes', 'ew_class_members', 'ew_class_log', 'ew_class_requests']) assert.equal((await w.db.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n, 0, t);
  await w.close();
});
