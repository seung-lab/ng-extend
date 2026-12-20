/**
 * Glia Quest (Ames 2026-12-18: "Glia are ready!"): the lab's 1,833 December
 * glia candidates, from "Glia Dec 2026 Handover" (src/data/glia-dec.ts, made by
 * scripts/make-glia-dec.py). A Lost Fragments group with its own Play card and
 * Cell Library tab, like Rogue Nuclei, served in the lab's Final Rank order
 * (1 is nearest the center of the volume).
 *
 * The lab's task (A), with Ames's choices of 2026-12-18:
 *   Is it a glia, yes or no: that alone can be sent.
 *   A glia: a point in the trunk of each one, optional.
 *   Not a glia: what kind of cell it is, optional.
 * No proofreading here (the lab's task B comes later). A glia answer also goes
 * into the Glia Quest's first stage, as the "It's a glia" box does. The answers
 * go to the Google Sheet "Pyr Glia Dec 2026" (functions/lost-fragments.js
 * writeGliaDecSheet).
 */
import { GLIA_DEC } from '../data/glia-dec';
import type { OrphanSeg } from '../data/orphan-segments';
import { ON_TEST_SITE } from '../hunt';
import { writeGuards } from '../secure_write';
import gliaImg from '../images/glia-quest-howto.png';

export const GLIA_CENSUS_TITLE = 'Glia Quest';
/** Off the test site only once its server code is deployed (Ames's "deploy"). */
export const GLIA_CENSUS_OPEN = true;
export const gliaCensusHere = (): boolean => ON_TEST_SITE || GLIA_CENSUS_OPEN;
/** The live server knows Glia Quest (ewSecureWrite and the sheet job deployed,
 *  the SQL applied). Until then the test site is a preview: nothing about one
 *  of these segments is sent anywhere. A headless test that answers the server
 *  itself sets window.__ngeGliaCensusServer. */
export const GLIA_CENSUS_SERVER = true;
export const gliaCensusServerOn = (): boolean => GLIA_CENSUS_SERVER || !!(window as any).__ngeGliaCensusServer;
export const GLIA_CENSUS_PREVIEW_NOTE = 'Preview: Glia Quest saves nothing yet. Claim and Submit start working once its server part is live.';

export const GLIA_CENSUS_ROWS: OrphanSeg[] = GLIA_DEC.map(([rank, , id, x, y, z, um3, distUm, soma]) => ({
  id, pt: [x, y, z], um3, flag: soma ? 'sg' : 'g', rank, soma: !!soma, distUm, gliaCensus: true,
}));
export const GLIA_CENSUS_IDS = new Set(GLIA_CENSUS_ROWS.map(r => r.id));
writeGuards.push((action, args) => {
  if (!action.startsWith('fragments.') || gliaCensusServerOn()) return null;
  const ids = [args.fragmentId, args.fromFragmentId].map(x => String(x || ''));
  return ids.some(id => GLIA_CENSUS_IDS.has(id)) ? GLIA_CENSUS_PREVIEW_NOTE : null;
});

/** Stage 1 is one question, is it a glia (Ames 2026-12-18: "we are looking for
 *  just saying, is it Glia, yes or no? Do not proofread yet"). The trunks and
 *  the cell type are extra, for those who can tell. */
export type GliaSort = '' | 'one' | 'several' | 'no';
/** One press each (Ames 2026-12-20: "Split fused glia"): the fused ones go on to Stage 2. */
export const GLIA_SORTS: { key: Exclude<GliaSort, ''>; label: string; short: string; tip: string }[] = [
  { key: 'one', label: 'Yes, one', short: 'One', tip: 'One glia. Not sure how many? Pick this.' },
  { key: 'several', label: 'Yes, fused', short: 'Fused', tip: 'Two or more glia stuck together. They go on to Stage 2, to be cut apart.' },
  { key: 'no', label: 'No', short: 'No', tip: 'Not a glia' },
];

/** The how to's first lines (Ames 2026-12-18: "is it Glia, yes or no? Do not
 *  proofread yet. This is Glia quest stage 1", "Stage 2 is proofreading"; since 2026-12-20
 *  "Split fused glia"). */
export const GLIA_CENSUS_HOWTO_LEAD = '<b>This is Stage 1: is it a glia, yes or no?</b> No cutting or proofreading here. Fused glia go on to Stage 2, where players cut them apart.';
/** The how to (admins edit it in the game, howto.glia_census). */
export const GLIA_CENSUS_HOWTO_LINES = [
  '<b>Look at it in 3D.</b> A glia is one tall column, covered in little barb-like projections. <a href="#" data-nge-action="see-glia">See a glia</a>.',
  '<b>One, or fused?</b> Count the columns. Two or more stuck together are fused. <a href="#" data-nge-action="see-glia-fused">See glia fused together</a>.',
  '<b>Press Submit.</b> The next one opens.',
  '<b>Want to add more?</b> Mark each glia\'s trunk, or say what kind of cell it is if it is not a glia. Both are optional.',
  '<b>New to glia?</b> <a href="#" data-nge-action="glia-tutorial">Take the tutorial</a>.',
];
/** The whole box, the same from the tab and the Play menu: Ames's glia on the
 *  left of the words (2026-12-18: "image on left of text"). */
export const GLIA_HOWTO = {
  kicker: GLIA_CENSUS_TITLE, title: 'How to do a Glia Quest',
  lead: GLIA_CENSUS_HOWTO_LEAD, leadKey: 'howto.glia_census.lead',
  steps: GLIA_CENSUS_HOWTO_LINES, stepsKey: 'howto.glia_census',
  imageKey: 'howto.glia_census.image', image: gliaImg, imageAlt: 'A Müller glia in 3D: one tall purple column with little projections all the way down',
  legend: [] as { name: string; color: string }[], tall: true, circuit: true,
};
/** Stage 2's how to, the same from its screen and the Play menu. */
/** Not a Quest: each split is a completed cell (Ames 2026-12-20). */
export const GLIA_SPLIT_TITLE = 'Glia Stage 2';
export const GLIA_SPLIT_HOWTO = {
  kicker: 'Glia Stage 2', title: 'How to split fused glia',
  lead: '<b>This is Stage 2: cut fused glia apart.</b> Many of these are two or more glia stuck together. Some are just one: press Not fused, then Submit. Your cuts are real edits, and each glia you finish, split or just one, counts as a completed cell.', leadKey: 'howto.glia_split.lead',
  steps: [
    '<b>Visit each glia.</b> Every glia is its own tall column, so count the columns. <a href="#" data-nge-action="see-glia-fused">See glia fused together</a>.',
    '<b>Find the join.</b> Press <b>F</b> for Find Path, <b>Ctrl+click</b> one glia and then the other, and press <b>Enter</b>. The path runs through the join.',
    '<b>Cut it.</b> Press <b>C</b> for Cut Mode. Put red points on one glia and blue on the other, near the join.',
    '<b>Add each glia.</b> Right-click inside one to put the crosshairs there, and press <b>Add glia</b>. Do it for every one you cut apart, as with other cells in Lost Fragments.',
    '<b>Press Submit.</b> Pyr checks they are separate. Glia often join in more than one place. If they are still together, find the next join.',
    '<b>New to this?</b> <a href="#" data-nge-action="glia-tutorial">Take the tutorial</a>.',
  ], stepsKey: 'howto.glia_split',
  imageKey: 'howto.glia_split.image', image: gliaImg, imageAlt: 'A Müller glia in 3D: one tall purple column with little projections all the way down',
  legend: [] as { name: string; color: string }[], tall: true, circuit: true,
};
