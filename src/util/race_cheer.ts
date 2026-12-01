/** Race the Lab cheer (Ames 2026-11-30: "a little game-wide confetti when one
 *  is done"). One realtime broadcast channel per page, nothing stored: the
 *  player who completes a race cell tells every open Pyr, and each shows
 *  gold confetti and a ribbon (components/RaceCheer.vue). */
import { supabase } from '../supabase';

export interface RaceCheerNews { name?: string; n?: number }

let channel: ReturnType<typeof supabase.channel> | null = null;
let ready: Promise<void> | null = null;
const listeners = new Set<(p: RaceCheerNews) => void>();
const endings = new Set<() => void>();

function join(): Promise<void> {
  if (ready) return ready;
  channel = supabase.channel('pyr-race-the-lab', { config: { broadcast: { self: false } } });
  channel.on('broadcast', { event: 'done' }, (m: any) => { for (const f of listeners) f(m?.payload || {}); });
  // A race cell ended without being proofread (Can't Complete): no cheer, but it may be the last.
  channel.on('broadcast', { event: 'ended' }, () => { for (const f of endings) f(); });
  const ch = channel;
  ready = new Promise<void>(resolve => {
    const t = setTimeout(resolve, 4000);
    ch.subscribe((s: string) => { if (s === 'SUBSCRIBED') { clearTimeout(t); resolve(); } });
  });
  return ready;
}

/** Hear every race cell completed by someone else. */
export function listenRace(f: (p: RaceCheerNews) => void): () => void {
  listeners.add(f);
  void join();
  return () => { listeners.delete(f); };
}

/** Hear that a race cell ended quietly, here or on another page: is the race won? */
export function listenRaceEnded(f: () => void): () => void {
  endings.add(f);
  void join();
  return () => { endings.delete(f); };
}

/** A race cell ended without a cheer (Can't Complete). */
export async function announceRaceEnded() {
  for (const f of endings) f();
  try {
    await join();
    await channel?.send({ type: 'broadcast', event: 'ended', payload: {} });
  } catch (e) { console.warn('[race] ended:', e); }
}

/** Called by the Cell Library when a race cell is completed: cheers on this
 *  page and tells every other open Pyr. */
export async function announceRaceDone(name: string, n: number) {
  document.dispatchEvent(new CustomEvent('nge:race-cell-done', { detail: { name, n } }));
  try {
    await join();
    await channel?.send({ type: 'broadcast', event: 'done', payload: { name, n } });
  } catch (e) { console.warn('[race] cheer:', e); }
}
