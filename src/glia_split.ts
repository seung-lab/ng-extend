/**
 * Glia Stage 2: split fused glia (Ames 2026-12-20: "Split fused
 * glia"). Which stage the Glia Quest tab shows, and the calls to ewMullerGlia
 * (functions/muller-glia.js), which knows the player from their CAVE token.
 * Tables: supabase-muller-glia.sql and supabase-muller-glia-stage2.sql.
 */
import { reactive } from 'vue';
import { functionUrl } from './functions_base';

/** The live server knows `fused`, holds and Stage 1's fused glia. Until then
 *  the test site plays Stage 2 on the lab's own 121 groups only, and Stage 1
 *  does not send a Fused answer (it would be saved without that word). A
 *  headless test that answers the server itself sets window.__ngeGliaStage2Server. */
export const GLIA_STAGE2_SERVER = true;
export const gliaStage2ServerOn = (): boolean => GLIA_STAGE2_SERVER || !!(window as any).__ngeGliaStage2Server;
export const GLIA_STAGE2_PREVIEW_NOTE = 'Preview: "Yes, fused" saves once its server part is live. Pick another answer, or Skip.';

const KEY = 'nge_glia_stage';
/** 1 is it a glia, 2 split fused glia, 3 the recheck: one or fused, for the glia
 *  tagged Yes before that was asked (Ames 2026-12-20: "Add the recheck"). */
export type GliaStageN = 1 | 2 | 3;
const load = (): GliaStageN => { try { const v = Number(sessionStorage.getItem(KEY)); return v === 2 || (v === 3 && (window as any).__ngeGliaRecheckServer) ? v as GliaStageN : v === 3 ? 2 : 1; } catch { return 1; } };
export const gliaStage = reactive({ n: load() as GliaStageN, recheckLeft: null as number | null });
/** The name of the stage in front, for the top bar and the Cell Library. */
export const gliaStageTitle = () => gliaStage.n === 2 ? 'Glia Stage 2' : gliaStage.n === 3 ? 'Glia Recheck' : 'Glia Quest';
/** The recheck is off: its glia went straight into Stage 2 (Ames 2026-12-20:
 *  "Yes, all in Stage 2"). The screen stays only for its test. */
export const GLIA_RECHECK_SERVER = false;
export const gliaRecheckOn = (): boolean => GLIA_RECHECK_SERVER || !!(window as any).__ngeGliaRecheckServer;
export function setGliaStage(n: GliaStageN) {
  gliaStage.n = n;
  try { sessionStorage.setItem(KEY, String(n)); } catch { /* private window */ }
}

export interface GliaPair { segmentId: string; glia: { index: string; at: string }[]; from?: 'lab' | 'quest'; sure?: boolean; at?: string; mine?: boolean }
export interface GliaStatus { installed: boolean; answered: number; unlockAfter: number; unlocked: boolean; split: number; splitAll: number; oneAll?: number }

async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  let token: string | null = null;
  try { token = JSON.parse(localStorage.getItem('auth_token_v2_https://global.daf-apis.com/sticky_auth') || '{}').accessToken || null; } catch { /* signed out */ }
  if (!token) throw new Error('Sign in to take a quest.');
  let response: Response;
  try {
    response = await fetch(functionUrl('ewMullerGlia'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', body: JSON.stringify({ action, token, ...body }) });
  } catch { throw new Error('Glia Quest could not be reached. Try again in a moment.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || 'Glia Quest could not be reached. Try again in a moment.'), { status: response.status });
  return result.data as T;
}
export const gliaStatus = () => call<GliaStatus>('glia.status');
export const gliaPairs = () => call<{ pairs: GliaPair[]; heldByOthers?: number; split: number }>('glia.pairs');
export const gliaOpen = (pairSegment: string) => call<{ done: boolean; roots: (string | null)[] }>('glia.open', { pairSegment });
export const gliaRelease = (pairSegment: string) => call('glia.release', { pairSegment });
export const gliaSingle = (pairSegment: string) => call<{ saved: boolean; quest?: boolean ; already?: boolean }>('glia.single', { pairSegment });
export const gliaCheck = (pairSegment: string, points?: number[][]) => call<{ split: boolean; already?: boolean; unreadable?: boolean; roots: (string | null)[] }>('glia.check', { pairSegment, points });
