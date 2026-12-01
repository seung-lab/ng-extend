'use strict';
// What a muted or hellbanned player may still write (Ames 2026-12-01).
// Everything is refused unless it is named here, so a place to write words
// that is added later starts out closed to them.
const crypto = require('crypto');

// Work, settings, and reports to the lab (how a player appeals).
const QUIET_TABLES = new Set(['edit_log', 'client_errors', 'tutorial_completions', 'tutorial_step_events', 'tutorial_practice_waitlist',
  'user_settings', 'user_views', 'chat_presence', 'notification_reads', 'badge_awards', 'special_badge_awards', 'site_issues']);
const PROFILE_WORDS = ['username', 'display_name', 'bio', 'flag', 'avatar_json', 'avatar_thumbnail_url'];
const rowsOf = body => (Array.isArray(body) ? body : [body]).filter(r => r && typeof r === 'object');

/** May this write go through for someone without a voice? */
function quietWrite(input) {
  const table = input.table, method = String(input.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return true;
  if (QUIET_TABLES.has(table)) return true;
  if (table === 'users') return !rowsOf(input.body).some(r => PROFILE_WORDS.some(k => k in r));
  // Their own saved links, kept private: no title or note on a shared one.
  if (table === 'working_links') return method === 'DELETE' || (method === 'POST' && !rowsOf(input.body).some(r => r.is_public || r.shared_group_id != null));
  // Taking down their own message or reaction.
  if (table === 'chat_messages' || table === 'chat_reactions') return method === 'DELETE';
  return false;
}
const QUIET_ACTIONS = /^(activity|pilot|outbox|nicknames|fragments)\.[a-zA-Z]+$|^notification\.self$/;
const quietAction = action => QUIET_ACTIONS.test(String(action || ''));

function mutedMessage(mute) {
  const until = mute && mute.until ? new Date(mute.until).toLocaleString('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' Eastern' : '';
  return `You are muted${until ? ` until ${until}` : ''}. Questions? Email support@eyewire.ai.`;
}
/** For someone hellbanned: the answer a saved row would have had. */
function echo(input, me, now = new Date()) {
  const method = String(input.method || '').toUpperCase();
  const rows = rowsOf(input.body).slice(0, 100).map(r => ({id: crypto.randomUUID(), ...r, user_id: me && me.id, created_at: now.toISOString()}));
  return {status: method === 'POST' ? 201 : 200, body: JSON.stringify(rows)};
}
/** A hellbanned player's own hidden messages, put back among everyone's. */
function mergeShadow(body, hidden, query) {
  let rows; try { rows = JSON.parse(body); } catch { return body; }
  if (!Array.isArray(rows) || !Array.isArray(hidden) || !hidden.length) return body;
  const all = [...rows, ...hidden];
  if (!all.every(r => r && r.created_at)) return body;
  const down = /^created_at\.desc/.test(String(query.get('order') || '')), limit = Number(query.get('limit') || 500);
  all.sort((a, b) => (Date.parse(a.created_at) - Date.parse(b.created_at)) * (down ? -1 : 1));
  return JSON.stringify(all.slice(0, limit));
}
module.exports = {quietWrite, quietAction, mutedMessage, echo, mergeShadow};
