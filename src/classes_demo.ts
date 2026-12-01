/**
 * Made-up class and chat reports, for looking at the screens on a test site
 * (src/classes.ts, demoAs). No server is asked and nothing is saved.
 */
import { demoAs } from './classes';

const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
const NAMES = ['axon_ace', 'bouton_bea', 'cilia_kid', 'dendrite_dan', 'endfoot_em', 'fovea_fin', 'glia_gwen', 'ganglion_gus', 'hippo_hana', 'ion_channel', 'juxtacell', 'kinesin_kai', 'lamina_lou', 'myelin_mo', 'node_nia', 'optic_oz', 'purkinje_pat', 'quantal_q'];
const cls: any = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Sample Class', school: 'Example College', starts: day(-12), ends: day(18), status: 'open',
  note: 'Finish the Merge and Cut tutorials first, then two Sandbox cells. Ask in lab if you get stuck.', goal: { tutorials: 3, cells: 2, match: 40 }, ranking: true, chat: false,
  seats: 20, domain: 'example.edu', joinUntil: new Date(Date.now() + 14 * 864e5).toISOString(), hasLink: true };
const students = NAMES.map((name, i) => {
  const cells_ok = [3, 2, 2, 0, 4, 1, 2, 0, 2, 5, 1, 2, 0, 3, 2, 1, 2, 0][i], tutorials = [4, 3, 3, 1, 5, 3, 3, 2, 3, 4, 3, 3, 0, 4, 3, 2, 3, 1][i];
  return { user_id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, name, tutorials, tutorial_minutes: tutorials * 11 + i, cells_ok, cells_tried: cells_ok + (cells_ok ? i % 3 : (i % 4) + (i === 3 ? 1 : 0)),
    best_match: cells_ok ? 44 + (i * 7) % 50 : (i % 4) * 5, verified_edits: cells_ok * 14 + i * 2, other_edits: i % 5 === 0 ? 2 : 0, days: Math.min(9, 1 + cells_ok + (i % 3)),
    last_at: i === 12 ? null : ago(60 * (3 + i * 5)), flags: i === 3 ? ['fast', 'low_match'] : i === 7 ? ['quick_tutorials'] : [], met: false };
});
let removed: any[] = [];
let muted: any[] = [
  { id: 1, user_id: 'u1', kind: 'mute', name: 'loud_larry', reason: 'Posting the same line over and over', by_name: 'mod_demo', by_role: 'moderator', created_at: ago(90), until: new Date(Date.now() + 22 * 36e5).toISOString() },
  { id: 2, user_id: 'u2', kind: 'hellban', name: 'mr_troll', reason: 'Insults after two mutes', by_name: 'admin_demo', by_role: 'admin', created_at: ago(3000), until: null },
];
let reports: any[] = [
  { message_id: 'm1', said: 'your cell is garbage and so are you', said_by: 'u3', said_by_name: 'grumpy_glia', at: ago(12), reasons: ['insult', 'being mean to a new player'], mine: false },
  { message_id: 'm2', said: 'buy cheap followers at spam dot example', said_by: 'u4', said_by_name: 'totally_real', at: ago(55), reasons: ['spam'], mine: false },
];
let mods: any[] = [{ user_id: 'u9', name: 'mod_demo', appointed_by_name: 'admin_demo', appointed_at: ago(9000) }];
let log: any[] = [{ id: 1, at: ago(90), by: 'mod_demo', action: 'mute', name: 'loud_larry', reason: 'Posting the same line over and over', text: '' }];
let requests: any[] = [{ id: 7, teacher_name: 'Sample Teacher', teacher_email: 'teacher@example.edu', school: 'Example College', starts_on: day(20), ends_on: day(60), size: 18, counts: 'Tutorials and two Sandbox cells', note: 'Sample request' }];
const role = () => (demoAs === 'admin' || demoAs === 'modadmin' ? 'admin' : demoAs === 'mod' ? 'moderator' : 'none');
const met = (s: any) => s.tutorials >= cls.goal.tutorials && s.cells_ok >= cls.goal.cells;
const noted = (action: string, name: string, reason: string) => { log = [{ id: log.length + 1, at: new Date().toISOString(), by: 'you', action, name, reason, text: '' }, ...log]; };

export async function demoCall(action: string, args: any): Promise<any> {
  await new Promise(r => setTimeout(r, 120));
  switch (action) {
    case 'class.me': return { classes: demoAs === 'teacher' || demoAs === 'student' ? [{ id: cls.id, name: cls.name, status: 'open', ends: cls.ends, role: demoAs }] : [], role: role(), mute: null };
    case 'class.preview': return { name: cls.name, school: cls.school, starts: cls.starts, ends: cls.ends, domain: cls.domain, ranking: cls.ranking };
    case 'class.join': return { id: cls.id, name: cls.name };
    case 'class.admin': return { requests, classes: [{ id: cls.id, name: cls.name, school: cls.school, teacher_email: 'teacher@example.edu', starts_on: cls.starts, ends_on: cls.ends, seats: cls.seats, status: cls.status }] };
    case 'class.approve': requests = requests.filter(r => r.id !== args.requestId); return { id: cls.id, name: args.name, teacherEmail: 'teacher@example.edu' };
    case 'class.decline': requests = requests.filter(r => r.id !== args.requestId); return {};
    case 'class.link': cls.hasLink = true; return { code: 'SampleLinkOnly-NotARealCode', until: cls.joinUntil };
    case 'class.stopLink': cls.hasLink = false; return {};
    case 'class.update': Object.assign(cls.goal, Object.fromEntries(['tutorials', 'cells', 'match'].filter(k => k in args.fields).map(k => [k, Number(args.fields[k])])));
      for (const k of ['note', 'ranking', 'chat', 'seats', 'domain']) if (k in args.fields) cls[k] = args.fields[k]; return cls;
    case 'class.remove': { const s = students.find(x => x.user_id === args.userId); if (s) { removed.push({ user_id: s.user_id, name: s.name }); (s as any).gone = true; } return {}; }
    case 'class.restore': { removed = removed.filter(x => x.user_id !== args.userId); const s: any = students.find(x => x.user_id === args.userId); if (s) s.gone = false; return {}; }
    case 'class.page': {
      const here = students.filter((s: any) => !s.gone).map(s => ({ ...s, met: met(s) }));
      const totals = { students: here.length, tutorials: here.reduce((n, s) => n + s.tutorials, 0), cells: here.reduce((n, s) => n + s.cells_ok, 0), edits: here.reduce((n, s) => n + s.verified_edits, 0), met: here.filter(s => s.met).length };
      const ranking = cls.ranking ? here.map(s => ({ name: s.name, cells: s.cells_ok })).sort((a, b) => b.cells - a.cells).slice(0, 10) : null;
      if (demoAs === 'student' || demoAs === 'join') return { role: 'student', class: cls, at: ago(4), totals, mine: here[5], ranking };
      return { role: demoAs === 'admin' ? 'admin' : 'teacher', class: cls, at: ago(4), totals, students: here, removed };
    }
    case 'mod.board': { const admin = role() === 'admin'; return { role: role(), reports, active: admin ? muted : muted.filter(m => m.kind === 'mute'), moderators: admin ? mods : [], log }; }
    case 'mod.find': return [...NAMES, 'loud_larry'].filter(n => n.startsWith(String(args.q).toLowerCase())).slice(0, 8).map(n => ({ id: 'id_' + n, name: n }));
    case 'mod.sanction': { const name = String(args.userId).replace('id_', ''), card = reports.find(r => r.said_by === args.userId);
      const who = card ? card.said_by_name : name;
      muted = [{ id: Date.now(), user_id: args.userId, kind: args.kind, name: who, reason: args.reason, by_name: 'you', by_role: role(), created_at: new Date().toISOString(), until: args.minutes ? new Date(Date.now() + args.minutes * 60000).toISOString() : null }, ...muted];
      reports = reports.filter(r => r.said_by !== args.userId); noted(args.kind, who, args.reason); return { target_name: who }; }
    case 'mod.lift': { const m = muted.find(x => x.id === args.id); muted = muted.filter(x => x.id !== args.id); noted('lift_' + m?.kind, m?.name, ''); return {}; }
    case 'mod.remove': case 'mod.closeReport': reports = reports.filter(r => r.message_id !== args.messageId); noted(action === 'mod.remove' ? 'remove' : 'fine', '', ''); return {};
    case 'mod.appoint': { const name = String(args.userId).replace('id_', ''); mods = args.on ? [{ user_id: args.userId, name, appointed_by_name: 'you', appointed_at: new Date().toISOString() }, ...mods] : mods.filter(m => m.user_id !== args.userId); noted(args.on ? 'appoint' : 'unappoint', name, ''); return {}; }
    default: return {};
  }
}
