/**
 * Rogue Nuclei (Ames 2026-12-18): the lab's 100 nuclei in the inner nuclear
 * layer (INL) with no cell attached, from the sheet "Pyr Christmas INL
 * nuclei". A Lost Fragments group with its own Play card and Cell Library tab,
 * like B/K Dendrites: the player starts at the nucleus, proofreads its cell,
 * and answers three things the lab's sheet asks (columns H, I, J):
 *   Is it a real nucleus?   Real nucleus (the default) or No nucleus
 *   Cell type               one of the sheet's INL types, optional
 *   Does the cell look normal?  Normal or Not normal
 * A distinct cell fused onto it (a bipolar, say) is cut off, proofread and
 * added as one of the fragment's other finished cells, as in Lost Fragments.
 * The answers go back to the sheet (functions/lost-fragments.js writeRogueSheet).
 *
 * The first three rows carry the lab's own answers: they are the examples in
 * the how to, never played.
 */
import { ROGUE_NUCLEI, type RogueNucleus } from '../data/rogue-nuclei';
import type { OrphanSeg } from '../data/orphan-segments';
import { ON_TEST_SITE } from '../hunt';
import { writeGuards } from '../secure_write';

/** Off the test site only once the server code is deployed (Ames's "deploy"). */
export const ROGUE_OPEN = false;
export const rogueHere = (): boolean => ON_TEST_SITE || ROGUE_OPEN;
/** The live server knows Rogue Nuclei (ewSecureWrite and the sheet job deployed,
 *  the SQL applied). Until then the test site is a preview: nothing about a
 *  Rogue Nucleus is sent anywhere, not a claim, not a CAVE point. A headless
 *  test that answers the server itself sets window.__ngeRogueServer. */
export const ROGUE_SERVER = false;
export const rogueServerOn = (): boolean => ROGUE_SERVER || !!(window as any).__ngeRogueServer;
export const ROGUE_PREVIEW_NOTE = 'Preview: Rogue Nuclei saves nothing yet. Claim and Complete start working once its server part is live.';

export const ROGUE_ROWS: OrphanSeg[] = ROGUE_NUCLEI.filter(r => !r.example).map(r => ({
  id: r.id, pt: r.pt, um3: r.um3, flag: 's', rank: r.rank, soma: true, distUm: r.distUm, rogue: true,
}));
export const ROGUE_IDS = new Set(ROGUE_ROWS.map(r => r.id));
writeGuards.push((action, args) => {
  if (!action.startsWith('fragments.') || rogueServerOn()) return null;
  const ids = [args.fragmentId, args.fromFragmentId].map(x => String(x || ''));
  return ids.some(id => ROGUE_IDS.has(id)) ? ROGUE_PREVIEW_NOTE : null;
});
export const ROGUE_EXAMPLES: RogueNucleus[] = ROGUE_NUCLEI.filter(r => !!r.example);

/** The sheet's dropdown (column I), in its order. Players read the long names. */
export const ROGUE_TYPES: { key: string; label: string }[] = [
  { key: 'Amacrine', label: 'Amacrine' },
  { key: 'Bipolar', label: 'Bipolar' },
  { key: 'SAC', label: 'Starburst amacrine (SAC)' },
  { key: 'Horizontal', label: 'Horizontal' },
  { key: 'dRGC', label: 'Displaced ganglion cell (dRGC)' },
  { key: 'Muller', label: 'Müller glia' },
  { key: 'Glia', label: 'Other glia' },
  { key: 'Vessel-related', label: 'Blood vessel cell' },
  // The sheet's word is Unknown; players read Other and say what it is (Ames 2026-12-18).
  { key: 'Unknown', label: 'Other' },
];
export const rogueTypeLabel = (k: string) => ROGUE_TYPES.find(t => t.key === k)?.label || k;

/** One of the lab's example cells, in a new tab: its own start view. */
export function openRogueExample(rank: number) {
  const ex = ROGUE_EXAMPLES.find(r => r.rank === rank);
  if (!ex) return;
  window.open(`${location.origin}${location.pathname}#!middleauth+https://global.daf-apis.com/nglstate/api/v1/${ex.state}`, '_blank', 'noopener');
}

/** The how to (admins edit it in the game, howto.rogue_nuclei). */
export const ROGUE_HOWTO_LINES = [
  '<b>Start at the nucleus.</b> Each one sits in the inner nuclear layer with no cell attached. Proofread its cell.',
  '<b>Real nucleus?</b> Yes unless the start point is not a nucleus at all.',
  '<b>Cell type.</b> Pick one if you can tell. Choose Other to say what it is.',
  '<b>Normal?</b> Some cells look wrong. <a href="#" data-nge-action="rogue-example-1">This blob</a> is likely a dead cell being digested by a Müller glia. <a href="#" data-nge-action="rogue-example-2">Another odd one</a>, and <a href="#" data-nge-action="rogue-example-3">a normal amacrine</a>.',
  '<b>Another cell fused on?</b> If a distinct cell, a bipolar for example, is stuck to yours, cut it off, proofread it, and add it under <b>Another cell fused onto it?</b> It goes to the lab as its own completed cell.',
  '<b>Complete.</b> The point is the nucleus. Press Complete.',
];
