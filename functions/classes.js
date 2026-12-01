'use strict';
// Classes (Ames 2026-12-01): a teacher asks, an admin approves, students join
// by a link, and the class has a private page. Tables: supabase-classes.sql.
const crypto = require('crypto');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const NAME = /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
// Anyone can have one of these, so it says nothing about a school.
const OPEN_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com']);
const AGREE_VERSION = '2026-12-01';
const CODE = /^[A-Za-z0-9_-]{27}$/;
const PAGE_MS = 10 * 60 * 1000, REFRESH_MS = 60 * 1000;
const BAD_LINK = 'This class link does not work. Ask your teacher for a new one.';
const NO_CLASS = 'There is no class here for you.';
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const uuid = (v, what) => { const s = String(v || '').toLowerCase(); if (!UUID.test(s)) fail(400, `Unknown ${what}.`); return s; };
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const int = (v, lo, hi, what) => { const n = Number(v); if (v === '' || v == null || !Number.isInteger(n) || n < lo || n > hi) fail(400, `${what} must be ${lo} to ${hi}.`); return n; };
const day = (v, what) => {
  const s = String(v || ''), t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z') : null;
  if (!t || isNaN(t) || t.toISOString().slice(0, 10) !== s) fail(400, `Please check the ${what}.`);
  return s;
};
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const newCode = () => crypto.randomBytes(20).toString('base64url');   // 160 bits
const hashOf = code => crypto.createHash('sha256').update('pyr-class:' + code).digest('hex');
const todayNY = now => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'}).format(now);
const post = (io, table, row, prefer) => io.sb(table, {method: 'POST', body: JSON.stringify(row), ...(prefer ? {headers: {Prefer: prefer}} : {})});
const patch = (io, path, row) => io.sb(path, {method: 'PATCH', body: JSON.stringify(row)});
const log = (io, id, action, detail) => post(io, 'ew_class_log', {class_id: id, actor: io.me ? io.me.id : null, action, detail: detail || {}}).catch(() => {});
const pages = new Map();  // class id -> {at, rows}
const needAdmin = io => { if (!io.isAdmin) fail(403, 'Admins only'); };

function dates(a, b, now) {
  const starts_on = day(a, 'start date'), ends_on = day(b, 'end date');
  if (ends_on < starts_on) fail(400, 'The end date is before the start date.');
  if (days(starts_on, ends_on) > 200) fail(400, 'A class can run for up to 200 days.');
  if (ends_on < todayNY(now)) fail(400, 'That end date has passed.');
  if (days(todayNY(now), starts_on) > 500) fail(400, 'That start date is too far away.');
  return {starts_on, ends_on};
}
function domainOf(v) {
  const s = clean(v, 120).toLowerCase().replace(/^@/, '');
  if (!s) return null;
  if (!DOMAIN.test(s)) fail(400, 'A school email ending looks like school.edu.');
  if (OPEN_DOMAINS.has(s)) fail(400, "Anyone can have that email. Use the school's own, or leave it empty.");
  return s;
}

/** The form on connectome.quest, with no sign in. */
async function request(args, io) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (a.website) return {requested: true};             // only a bot fills this
  const teacher_name = clean(a.name, 120), teacher_email = clean(a.email, 254).toLowerCase(), school = clean(a.school, 160);
  if (!NAME.test(teacher_name)) fail(400, 'Your name can have letters, spaces, periods, apostrophes and hyphens only.');
  if (!EMAIL.test(teacher_email)) fail(400, 'Please check your email address.');
  if (school.length < 2 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'&()/-]*$/u.test(school)) fail(400, 'Please add your school.');
  const d = dates(a.starts, a.ends, io.now), size = int(a.size, 1, 300, 'Class size');
  if (a.adults !== true) fail(400, 'For now, classes are for students who are all 18 or older.');
  if (a.agree !== true) fail(400, 'Please tick the box to say you agree to the Principles and Terms.');
  const open = await io.sb('ew_class_requests?teacher_email=eq.' + encodeURIComponent(teacher_email) + '&status=eq.new&select=id&limit=1');
  if (open.length) return {requested: true};
  await post(io, 'ew_class_requests', {teacher_name, teacher_email, school, ...d, size, counts: clean(a.counts, 500), note: clean(a.note, 1000)});
  // The bell says only that there is one: the details stay on the admin page.
  try { await io.bellAdmins({title: 'A teacher asks for a class', body: `About ${size} students. Open the burger menu, All classes.`}); } catch (e) { console.warn('[class] bell failed', e && e.message); }
  return {requested: true};
}

/** The class, and what this person is in it. Anyone else gets the same answer
 *  as for a class that does not exist. */
async function asRole(io, id, allowed) {
  if (!UUID.test(String(id || ''))) fail(404, NO_CLASS);
  const c = (await io.sb('ew_classes?id=eq.' + String(id).toLowerCase() + '&select=*&limit=1'))[0] || null;
  let role = null;
  if (c) {
    if (io.isAdmin) role = 'admin';
    else if (c.teacher_email === String(io.who.email).toLowerCase()) role = 'teacher';
    else if (io.me) {
      const m = (await io.sb(`ew_class_members?class_id=eq.${c.id}&user_id=eq.${io.me.id}&left_at=is.null&removed_at=is.null&select=user_id&limit=1`))[0];
      if (m) role = 'student';
    }
  }
  if (!role || !allowed.includes(role)) fail(404, NO_CLASS);
  if (role === 'teacher' && io.me && c.teacher_user !== io.me.id) await patch(io, 'ew_classes?id=eq.' + c.id, {teacher_user: io.me.id});
  return {c, role};
}
const STAFF = ['admin', 'teacher'];
const pub = c => ({id: c.id, name: c.name, school: c.school, starts: c.starts_on, ends: c.ends_on, status: c.status, note: c.note,
  goal: {tutorials: c.goal_tutorials, cells: c.goal_cells, match: c.goal_match}, ranking: c.show_ranking, chat: c.chat_on});
const forStaff = c => ({...pub(c), seats: c.seats, domain: c.email_domain, joinUntil: c.join_until, hasLink: !!c.join_hash});

async function pageRows(io, c, refresh) {
  const had = pages.get(c.id), now = io.now.getTime();
  if (had && now - had.at < (refresh ? REFRESH_MS : PAGE_MS)) return had;
  const page = {at: now, rows: await io.sb('rpc/ew_class_page', {method: 'POST', body: JSON.stringify({p_class: c.id})})};
  pages.set(c.id, page);
  if (pages.size > 200) pages.delete(pages.keys().next().value);
  return page;
}
const met = (r, c) => r.tutorials >= c.goal_tutorials && r.cells_ok >= c.goal_cells;

async function classPage(args, io) {
  const {c, role} = await asRole(io, args.id, ['admin', 'teacher', 'student']);
  const staff = STAFF.includes(role);
  const {rows, at} = await pageRows(io, c, staff && args.refresh === true);
  const totals = {students: rows.length, tutorials: 0, cells: 0, edits: 0, met: 0};
  for (const r of rows) { totals.tutorials += r.tutorials; totals.cells += r.cells_ok; totals.edits += r.verified_edits; if (met(r, c)) totals.met++; }
  const base = {role, class: staff ? forStaff(c) : pub(c), at: new Date(at).toISOString(), totals};
  if (staff) {
    await log(io, c.id, 'view', {role});
    const gone = await io.sb(`ew_class_members?class_id=eq.${c.id}&removed_at=not.is.null&select=user_id&limit=300`);
    const people = gone.length ? await io.sb(`users?id=in.(${gone.map(g => g.user_id).join(',')})&select=id,username,display_name`) : [];
    return {...base, students: rows.map(r => ({...r, met: met(r, c)})), removed: people.map(u => ({user_id: u.id, name: u.username || u.display_name || 'Player'}))};
  }
  const r = rows.find(x => x.user_id === io.me.id);
  return {...base,
    mine: r ? {name: r.name, tutorials: r.tutorials, cells_ok: r.cells_ok, cells_tried: r.cells_tried, best_match: r.best_match, verified_edits: r.verified_edits, days: r.days, met: met(r, c)} : null,
    // Only if the teacher turned it on, and only a name and one number.
    ranking: c.show_ranking ? rows.map(x => ({name: x.name, cells: x.cells_ok})).sort((x, y) => y.cells - x.cells || x.name.localeCompare(y.name)).slice(0, 10) : null};
}

async function handle(action, args, io) {
  if (action === 'class.request') return request(args, io);
  if (!io.who) fail(401, 'Sign in to Pyr first.');
  switch (action) {
    // ── students ──
    case 'class.preview': {
      if (!CODE.test(String(args.code || ''))) fail(404, BAD_LINK);
      const c = (await io.sb('ew_classes?join_hash=eq.' + hashOf(args.code) + '&status=eq.open&select=*&limit=1'))[0];
      if (!c || !c.join_until || Date.parse(c.join_until) < io.now.getTime() || c.ends_on < todayNY(io.now)) fail(404, BAD_LINK);
      return {name: c.name, school: c.school, starts: c.starts_on, ends: c.ends_on, domain: c.email_domain, ranking: c.show_ranking};
    }
    case 'class.join': {
      if (!CODE.test(String(args.code || ''))) fail(404, BAD_LINK);
      if (!io.me) fail(403, 'Choose a username first.');
      if (args.adult !== true) fail(400, 'For now, classes are for students who are 18 or older.');
      if (args.agree !== true) fail(400, 'Please tick both boxes to join.');
      const out = await io.sb('rpc/ew_class_join', {method: 'POST', body: JSON.stringify({p_user: io.me.id, p_email: io.who.email,
        p_cave: io.who.caveId == null ? null : String(io.who.caveId), p_hash: hashOf(args.code), p_version: AGREE_VERSION})});
      pages.delete(out.class_id);
      return {id: out.class_id, name: out.name};
    }
    case 'class.leave': {
      const {c} = await asRole(io, args.id, ['student']);
      await patch(io, `ew_class_members?class_id=eq.${c.id}&user_id=eq.${io.me.id}`, {left_at: io.now.toISOString()});
      pages.delete(c.id); await log(io, c.id, 'leave');
      return {left: true};
    }
    // ── everyone in a class ──
    // Asked once when a player signs in: their classes, whether they moderate,
    // and whether they are muted. Never says hellban.
    case 'class.me': {
      const [list, role] = await Promise.all([handle('class.mine', {}, io),
        io.me ? io.sb('rpc/ew_mod_role', {method: 'POST', body: JSON.stringify({p_user: io.me.id})}) : 'none']);
      return {classes: list, role, mute: io.mute || null};
    }
    case 'class.mine': {
      const email = encodeURIComponent(String(io.who.email).toLowerCase());
      const [teaching, member] = await Promise.all([
        io.sb(`ew_classes?teacher_email=eq.${email}&select=id,name,status,ends_on&order=starts_on.desc&limit=20`),
        io.me ? io.sb(`ew_class_members?user_id=eq.${io.me.id}&left_at=is.null&removed_at=is.null&select=class_id&limit=20`) : [],
      ]);
      const inClass = member.length ? await io.sb(`ew_classes?id=in.(${member.map(m => m.class_id).join(',')})&select=id,name,status,ends_on&order=starts_on.desc&limit=20`) : [];
      const short = (c, role) => ({id: c.id, name: c.name, status: c.status, ends: c.ends_on, role});
      return [...teaching.map(c => short(c, 'teacher')), ...inClass.map(c => short(c, 'student'))];
    }
    case 'class.page': return classPage(args, io);
    // ── the teacher, and admins ──
    case 'class.update': {
      const {c} = await asRole(io, args.id, STAFF);
      const f = args.fields && typeof args.fields === 'object' ? args.fields : {}, row = {};
      if ('tutorials' in f) row.goal_tutorials = int(f.tutorials, 0, 20, 'Tutorials');
      if ('cells' in f) row.goal_cells = int(f.cells, 0, 100, 'Cells');
      if ('match' in f) row.goal_match = int(f.match, 0, 100, 'Match');
      if ('note' in f) row.note = String(f.note ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]+/g, ' ').trim().slice(0, 600);
      if ('ranking' in f) row.show_ranking = f.ranking === true;
      // Posting in chat, seats and who may join are the lab's to set.
      if (io.isAdmin) {
        if ('chat' in f) row.chat_on = f.chat === true;
        if ('seats' in f) row.seats = int(f.seats, 1, 300, 'Seats');
        if ('domain' in f) row.email_domain = domainOf(f.domain);
        if ('ends' in f) row.ends_on = dates(c.starts_on, f.ends, io.now).ends_on;
      }
      if (!Object.keys(row).length) fail(400, 'Nothing to change.');
      const out = (await patch(io, 'ew_classes?id=eq.' + c.id, row))[0];
      pages.delete(c.id); await log(io, c.id, 'update', {fields: Object.keys(row)});
      return forStaff(out);
    }
    case 'class.link': {
      const {c} = await asRole(io, args.id, STAFF);
      if (c.status !== 'open' || c.ends_on < todayNY(io.now)) fail(409, 'This class is closed.');
      const code = newCode();
      const until = new Date(Math.min(io.now.getTime() + 30 * 864e5, Date.parse(c.ends_on + 'T23:59:59Z') + 864e5)).toISOString();
      // The old link stops working. The code is shown once and never kept.
      await patch(io, 'ew_classes?id=eq.' + c.id, {join_hash: hashOf(code), join_until: until});
      await log(io, c.id, 'link');
      return {code, until};
    }
    case 'class.stopLink': {
      const {c} = await asRole(io, args.id, STAFF);
      await patch(io, 'ew_classes?id=eq.' + c.id, {join_hash: null, join_until: null}); await log(io, c.id, 'stop_link');
      return {stopped: true};
    }
    case 'class.remove': case 'class.restore': {
      const {c} = await asRole(io, args.id, STAFF), student = uuid(args.userId, 'student');
      await patch(io, `ew_class_members?class_id=eq.${c.id}&user_id=eq.${student}`, {removed_at: action === 'class.remove' ? io.now.toISOString() : null});
      pages.delete(c.id); await log(io, c.id, action.slice(6), {student});
      return {done: true};
    }
    case 'class.close': {
      const {c} = await asRole(io, args.id, STAFF);
      await patch(io, 'ew_classes?id=eq.' + c.id, {status: 'closed', join_hash: null, join_until: null}); await log(io, c.id, 'close');
      return {closed: true};
    }
    case 'class.delete': {
      const {c} = await asRole(io, args.id, STAFF);
      if (args.name !== c.name) fail(400, 'Type the class name to delete it.');
      await io.sb('ew_classes?id=eq.' + c.id, {method: 'DELETE'}); pages.delete(c.id);
      return {deleted: true};
    }
    // ── admins ──
    case 'class.admin': {
      needAdmin(io);
      const [requests, classes] = await Promise.all([
        io.sb('ew_class_requests?status=eq.new&select=*&order=created_at.desc&limit=100'),
        io.sb('ew_classes?select=id,name,school,teacher_email,starts_on,ends_on,seats,status&order=created_at.desc&limit=100'),
      ]);
      return {requests, classes};
    }
    case 'class.approve': {
      needAdmin(io);
      const id = int(args.requestId, 1, 1e12, 'Request');
      const r = (await io.sb(`ew_class_requests?id=eq.${id}&status=eq.new&select=*&limit=1`))[0];
      if (!r) fail(409, 'That request was already decided.');
      const name = clean(args.name, 80);
      if (name.length < 3) fail(400, 'Please give the class a name.');
      const seats = int(args.seats == null ? r.size : args.seats, 1, 300, 'Seats'), email_domain = domainOf(args.domain);
      // Only the first press decides, if two admins press at once.
      const won = await patch(io, `ew_class_requests?id=eq.${id}&status=eq.new`, {status: 'approved', decided_at: io.now.toISOString(), decided_by: io.me ? io.me.id : null});
      if (!won || !won.length) fail(409, 'That request was already decided.');
      const c = (await post(io, 'ew_classes', {name, school: r.school, teacher_email: r.teacher_email, starts_on: r.starts_on, ends_on: r.ends_on, seats, email_domain, created_by: io.me ? io.me.id : null}))[0];
      // The teacher is let in to the beta; one who was paused stays paused.
      await post(io, 'pilot_members?on_conflict=email', {email: r.teacher_email, enabled: true}, 'resolution=ignore-duplicates,return=representation');
      await log(io, c.id, 'create');
      return {id: c.id, name: c.name, teacherEmail: r.teacher_email};
    }
    case 'class.decline': {
      needAdmin(io);
      await patch(io, `ew_class_requests?id=eq.${int(args.requestId, 1, 1e12, 'Request')}&status=eq.new`, {status: 'declined', decided_at: io.now.toISOString(), decided_by: io.me ? io.me.id : null});
      return {declined: true};
    }
    default: return fail(400, 'Unknown action.');
  }
}

/** Is this player a student whose class has not been given posting in chat? */
async function chatOff(sb, me, now = new Date()) {
  try {
    const rows = await sb(`ew_class_members?user_id=eq.${me.id}&left_at=is.null&removed_at=is.null&select=joined_at,ew_classes(status,chat_on,ends_on)&limit=10`);
    return rows.some(r => r.ew_classes && r.ew_classes.status === 'open' && !r.ew_classes.chat_on && r.ew_classes.ends_on >= todayNY(now));
  } catch (e) { if (/supabase 40[04]/.test(String(e && e.message))) return false; throw e; }
}
module.exports = {handle, chatOff, newCode, hashOf, AGREE_VERSION, clearPages: () => pages.clear()};
