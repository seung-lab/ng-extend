/**
 * Which Lost Fragments category is in front: the whole tab, or B/K Dendrites
 * on its own (Ames 2026-12-09: "we need them in a special category", then
 * "Both": its own Play menu card and its own Cell Library tab).
 *
 * Both share the Lost Fragments tab underneath (one checklist, one slim bar,
 * one Play loop); this only says which face it shows. Kept for the session,
 * and the Play card's choice for next time.
 */
import { reactive } from 'vue';

export type FragmentFocus = '' | 'bk' | 'rogue';
const KEY = 'nge_fragment_focus';
function load(): FragmentFocus {
  try { const v = sessionStorage.getItem(KEY) || localStorage.getItem(KEY); return v === 'bk' || v === 'rogue' ? v : ''; } catch { return ''; }
}
export const fragmentFocus = reactive({
  group: load() as FragmentFocus,
  /** B/K Dendrites still to do, once the tab has read the counts. */
  bkOpen: null as number | null,
  /** Rogue Nuclei still to do, once the tab has read the answers. */
  rogueOpen: null as number | null,
});
export function setFragmentFocus(g: FragmentFocus) {
  fragmentFocus.group = g;
  try { sessionStorage.setItem(KEY, g); localStorage.setItem(KEY, g); } catch { /* private window */ }
}
export const BK_TITLE = 'B/K Dendrites';
/** Rogue Nuclei (Ames 2026-12-18): its own Play card and tab too (util/rogue_nuclei.ts). */
export const ROGUE_TITLE = 'Rogue Nuclei';
