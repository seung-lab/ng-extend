'use strict';

const {activeSanctions, sanctionsOf} = require('./sanctions');
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
function requirePilot(ctx) {
  if (!ctx.who || !ctx.me) fail(401, 'Sign in and create your EyeWire II profile first.');
  if (!ctx.isAdmin && !ctx.isPilot) fail(403, 'This pilot is for invited testers. Ask an EyeWire II admin to add your sign-in email.');
}

const SUSPENDED = 'This account is suspended. Email support@eyewire.ai.';
async function pilotContext(sb, who) {
  if (!who) return {who:null, me:null, isAdmin:false, isPilot:false, mute:null, hell:false};
  const email = encodeURIComponent(who.email);
  const [people, admins, members, list] = await Promise.all([
    sb('users?middleauth_email=eq.'+email+'&select=id,display_name,username,total_edits&limit=1'),
    sb('admins?email=eq.'+email+'&select=id&limit=1'),
    sb('pilot_members?email=eq.'+email+'&enabled=eq.true&select=email&limit=1'),
    activeSanctions(sb),
  ]);
  const me = people[0] || null, isAdmin = admins.length>0;
  // Admins are never muted or banned (supabase-moderation.sql refuses it), so
  // a bad row cannot lock the lab out.
  const s = isAdmin ? {ban:null, hellban:null, mute:null} : sanctionsOf(list, who, me);
  // A ban is decided HERE, the one place every server function learns who is
  // asking, so no function can forget to check it.
  if (s.ban) fail(403, SUSPENDED);
  return {who, me, isAdmin, isPilot:members.length>0, mute:s.mute, hell:!!s.hellban};
}
module.exports = {requirePilot, pilotContext, fail, SUSPENDED};
