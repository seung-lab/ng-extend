'use strict';
// Moderation actions (Ames 2026-12-01). Who may do what is decided in the
// database (supabase-moderation.sql); this shapes the request and answers.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const uuid = (v, what) => { const s = String(v || '').toLowerCase(); if (!UUID.test(s)) fail(400, `Unknown ${what}.`); return s; };
// Control characters and the ones that hide or turn text around.
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const md = s => line(s, 500).replace(/[\\`*_{}\[\]()#+!|<>~&:@]/g, c => '\\' + c);
const rpc = (io, fn, args) => io.sb('rpc/' + fn, {method: 'POST', body: JSON.stringify(args)});
const KIND_WORD = {mute: 'muted', ban: 'banned', hellban: 'hellbanned'};
const nameOf = u => (u && (u.username || u.display_name)) || 'Player';
const when = iso => new Date(iso).toLocaleString('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' Eastern';
async function quietly(fn) { try { await fn(); } catch (e) { console.warn('[mod] bell failed', e && e.message); } }
// Admins hear of everything a moderator does; an admin's own need no bell.
const tellAdmins = (io, role, title, why) => (role === 'moderator' ? quietly(() => io.bellStaff([], {title: line(title, 120), body: why ? `Reason: ${md(why)}` : 'Open Moderation in the menu to look.'})) : null);

async function report(args, io) {
  const out = await rpc(io, 'ew_report_message', {p_user: io.me.id, p_message: uuid(args.messageId, 'message'), p_reason: line(args.reason, 300)});
  if (out.fresh) await quietly(async () => {
    const mods = await io.sb('ew_moderators?select=user_id&limit=100');
    await io.bellStaff(mods.map(m => m.user_id), {title: 'A chat message was reported', body: `A message from ${md(out.name)}. Open Moderation in the menu to look.`});
  });
  return {reported: true};
}

async function board(io, role) {
  const admin = role === 'admin', me = io.me;
  const [reports, active, mods, log] = await Promise.all([
    io.sb('ew_chat_reports?handled_at=is.null&select=message_id,reason,said_by,said_by_name,said,created_at&order=created_at.desc&limit=100'),
    io.sb('ew_sanctions?lifted_at=is.null&select=id,user_id,kind,reason,by_name,by_role,created_at,until&order=created_at.desc&limit=200' + (admin ? '' : '&kind=eq.mute')),
    admin ? io.sb('ew_moderators?select=user_id,appointed_by_name,appointed_at&order=appointed_at.desc&limit=100') : [],
    io.sb('ew_mod_log?select=id,at,actor_name,action,target_name,detail&order=id.desc&limit=60' + (admin ? '' : '&actor=eq.' + me.id)),
  ]);
  const live = active.filter(s => !s.until || Date.parse(s.until) > io.now.getTime());
  const ids = [...new Set([...live.map(s => s.user_id), ...mods.map(m => m.user_id)].filter(Boolean))].slice(0, 200);
  const people = ids.length ? await io.sb(`users?id=in.(${ids.join(',')})&select=id,username,display_name`) : [];
  const names = Object.fromEntries(people.map(u => [u.id, nameOf(u)]));
  // One card a message, with what was said about it, never who reported it.
  const cards = new Map();
  for (const r of reports) {
    const c = cards.get(r.message_id) || {message_id: r.message_id, said: r.said, said_by: r.said_by, said_by_name: r.said_by_name, at: r.created_at, reasons: [], mine: r.said_by === me.id};
    c.reasons.push(r.reason); cards.set(r.message_id, c);
  }
  return {role, reports: [...cards.values()], active: live.map(s => ({...s, name: names[s.user_id] || 'Player'})),
    moderators: mods.map(m => ({...m, name: names[m.user_id] || 'Player'})),
    log: log.map(l => { const d = l.detail || {}; return {id: l.id, at: l.at, by: l.actor_name, action: l.action, name: l.target_name,
      reason: d.reason || d.note || '', text: l.action === 'remove' && d.message ? d.message.text : ''}; })};
}

async function handle(action, args, io) {
  const me = io.me;
  if (!me) fail(403, 'No Pyr profile.');
  // A hellban is never said back to the person it is on.
  if (action === 'mod.me') return {role: await rpc(io, 'ew_mod_role', {p_user: me.id}), mute: io.mute || null};
  if (action === 'mod.report') {
    if (io.hell) return {reported: true};
    if (io.mute) fail(403, 'You are muted. Questions? Email support@eyewire.ai.');
    return report(args, io);
  }
  const role = await rpc(io, 'ew_mod_role', {p_user: me.id});
  if (role !== 'admin' && role !== 'moderator') fail(403, 'Moderators only');
  const by = nameOf(me);
  switch (action) {
    case 'mod.board': return board(io, role);
    case 'mod.find': {
      const q = line(args.q, 40).replace(/[^\p{L}\p{N}_\- ]/gu, '');
      if (q.length < 2) return [];
      const rows = await io.sb('users?or=' + encodeURIComponent(`(username.ilike."${q}*",display_name.ilike."${q}*")`) + '&select=id,username,display_name&limit=8');
      return rows.map(u => ({id: u.id, name: nameOf(u)}));
    }
    case 'mod.sanction': {
      const kind = String(args.kind || ''), minutes = args.minutes == null ? null : args.minutes;
      if (minutes !== null && !Number.isSafeInteger(minutes)) fail(400, 'Choose a length');
      if (minutes !== null && (minutes < 1 || minutes > 525600)) fail(400, 'Choose a length');
      const out = await rpc(io, 'ew_sanction', {p_actor: me.id, p_target: uuid(args.userId, 'player'), p_kind: kind, p_minutes: minutes, p_reason: line(args.reason, 500)});
      io.forget();
      // A mute tells the player, with the reason and how to appeal. A ban or a
      // hellban sends nothing.
      if (kind === 'mute') await quietly(() => io.bell([out.target], {title: 'You are muted in chat',
        body: `${out.until ? `Until ${when(out.until)}.` : 'Until an admin lifts it.'} Reason: ${md(args.reason)}\n\nYou can still play. Questions? Email support@eyewire.ai.`}));
      await tellAdmins(io, role, `${by} ${KIND_WORD[kind]} ${out.target_name}`, args.reason);
      return out;
    }
    case 'mod.lift': {
      if (!Number.isSafeInteger(args.id) || args.id < 1) fail(400, 'Unknown.');
      const out = await rpc(io, 'ew_lift', {p_actor: me.id, p_id: args.id, p_note: line(args.note, 500)});
      io.forget();
      if (out.kind === 'mute' && out.target) await quietly(() => io.bell([out.target], {title: 'You can chat again', body: 'Your mute was lifted.'}));
      await tellAdmins(io, role, `${by} lifted a ${out.kind}`, args.note);
      return out;
    }
    case 'mod.appoint': {
      const out = await rpc(io, 'ew_set_moderator', {p_actor: me.id, p_target: uuid(args.userId, 'player'), p_on: args.on === true});
      if (out.moderator) await quietly(() => io.bell([out.target], {title: 'You are a Pyr moderator',
        body: 'You can mute players for up to 7 days and remove chat messages. Right click React on a message, or open Moderation in the menu. Everything is logged. Thank you for looking after chat.'}));
      return out;
    }
    case 'mod.remove': {
      const out = await rpc(io, 'ew_remove_message', {p_actor: me.id, p_message: uuid(args.messageId, 'message'), p_reason: line(args.reason, 500)});
      await tellAdmins(io, role, `${by} removed a chat message`, args.reason);
      return out;
    }
    case 'mod.closeReport': return rpc(io, 'ew_close_report', {p_actor: me.id, p_message: uuid(args.messageId, 'message')});
    default: return fail(400, 'Unknown action.');
  }
}
module.exports = {handle};
