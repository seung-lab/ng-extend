/**
 * Classes and moderation, the browser's side (Ames 2026-12-01). The rules are
 * the server's: functions/classes.js, functions/moderation.js and the database
 * functions behind them. Nothing here decides anything.
 */
import { reactive, ref } from 'vue';
import { secureWrite } from './secure_write';

export interface ClassShort { id: string; name: string; status: string; ends: string; role: 'teacher' | 'student'; }
export interface ClassInfo {
  id: string; name: string; school: string; starts: string; ends: string; status: string; note: string;
  goal: { tutorials: number; cells: number; match: number }; ranking: boolean; chat: boolean;
  seats?: number; domain?: string | null; joinUntil?: string | null; hasLink?: boolean;
}
export interface ClassStudent {
  user_id: string; name: string; tutorials: number; tutorial_minutes: number; cells_ok: number; cells_tried: number; best_match: number;
  verified_edits: number; other_edits: number; days: number; last_at: string | null; flags: string[]; met: boolean;
}
export interface ClassPage {
  role: 'admin' | 'teacher' | 'student'; class: ClassInfo; at: string;
  totals: { students: number; tutorials: number; cells: number; edits: number; met: number };
  students?: ClassStudent[]; removed?: { user_id: string; name: string }[];
  mine?: { name: string; tutorials: number; cells_ok: number; cells_tried: number; best_match: number; verified_edits: number; days: number; met: boolean } | null;
  ranking?: { name: string; cells: number }[] | null;
}

/** Sample data in place of the server, for looking at the screens on a test
 *  site (?classdemo=teacher, student, join, admin, mod). Never on the live
 *  site: the choice is made from the address the page was opened at. */
const host = window.location.hostname;
const TEST_HOST = host === 'localhost' || host === '127.0.0.1' || /^claude-[a-z0-9-]+-dot-brain-wire-dot-seung-lab\.ue\.r\.appspot\.com$/.test(host);
const params = new URLSearchParams(window.location.search);
export const demoAs: string = TEST_HOST ? (params.get('classdemo') || '').replace(/[^a-z]/g, '') : '';

export async function callClasses<T = any>(action: `class.${string}` | `mod.${string}`, args: Record<string, any> = {}): Promise<T> {
  if (demoAs) return (await import('./classes_demo')).demoCall(action, args) as Promise<T>;
  return secureWrite<T>(action, args);
}

/** What this player is: asked once, after signing in. */
export const classState = reactive({ ready: false, classes: [] as ClassShort[], role: 'none' as 'none' | 'moderator' | 'admin', mute: null as null | { until: string | null; reason: string } });
export async function loadClassState() {
  try {
    const s = await callClasses<any>('class.me');
    classState.classes = s?.classes ?? []; classState.role = s?.role ?? 'none'; classState.mute = s?.mute ?? null;
  } catch { /* not set up yet, or not signed in: the menu shows nothing */ }
  classState.ready = true;
}

/** "?join=CODE": taken off the address at once, so it is not left in the
 *  history, a screenshot or a shared link. Kept for this tab only, because
 *  signing in reloads the page. */
const JOIN_KEY = 'nge_class_join';
export const joinCode = ref((() => {
  try {
    const u = new URL(window.location.href), code = u.searchParams.get('join') || '';
    if (u.searchParams.has('join')) { u.searchParams.delete('join'); history.replaceState(history.state, '', u.toString()); }
    if (/^[A-Za-z0-9_-]{27}$/.test(code)) { sessionStorage.setItem(JOIN_KEY, code); return code; }
    const kept = sessionStorage.getItem(JOIN_KEY) || '';
    return /^[A-Za-z0-9_-]{27}$/.test(kept) ? kept : '';
  } catch { return ''; }
})());
if (demoAs === 'join') joinCode.value = 'demo'.padEnd(27, 'x');
export function forgetJoin() { joinCode.value = ''; try { sessionStorage.removeItem(JOIN_KEY); } catch { /* nothing kept */ } }
export const joinLink = (code: string) => `${window.location.origin}/?join=${code}`;

export const FLAGS: Record<string, string> = {
  fast: '20 or more edits inside one minute',
  low_match: '3 or more Sandbox cells under 20% Match, and none that reached the goal',
  back_and_forth: 'Many merges and cuts, and no cell that reached the goal',
  quick_tutorials: 'Tutorials finished in under a minute each',
  unverified: 'Most edits could not be confirmed with the graph server',
};

/** A cell that begins with = + - or @ can run as a formula in a spreadsheet. */
const safe = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
export function classCsv(page: ClassPage): string {
  const head = ['Username', 'Goal met', 'Tutorials', 'Tutorial minutes', 'Sandbox cells at goal', 'Sandbox cells tried', 'Best Match %', 'Confirmed edits', 'Other edits', 'Days active', 'Check'];
  const rows = (page.students ?? []).map(s => [s.name, s.met ? 'yes' : 'no', s.tutorials, s.tutorial_minutes, s.cells_ok, s.cells_tried, s.best_match, s.verified_edits, s.other_edits, s.days, s.flags.map(f => FLAGS[f] || f).join('; ')]);
  return [head, ...rows].map(r => r.map(safe).join(',')).join('\r\n');
}
