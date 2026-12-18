/**
 * Glia Quest (Ames 2026-12-18: "Glia are ready!"): the lab's 1,833 December
 * glia candidates, from "Glia Dec 2026 Handover" (src/data/glia-dec.ts, made by
 * scripts/make-glia-dec.py). A Lost Fragments group with its own Play card and
 * Cell Library tab, like Rogue Nuclei, served in the lab's Final Rank order
 * (1 is nearest the center of the volume).
 *
 * The lab's task (A), with Ames's choices of 2026-12-18:
 *   One glia, several glia fused, or not a glia.
 *   A glia: a point in the trunk of EACH glia ("A point in each trunk").
 *   Not a glia: pick what kind of cell it is, done ("Pick a type, done").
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
export const GLIA_CENSUS_OPEN = false;
export const gliaCensusHere = (): boolean => ON_TEST_SITE || GLIA_CENSUS_OPEN;
/** The live server knows Glia Quest (ewSecureWrite and the sheet job deployed,
 *  the SQL applied). Until then the test site is a preview: nothing about one
 *  of these segments is sent anywhere. A headless test that answers the server
 *  itself sets window.__ngeGliaCensusServer. */
export const GLIA_CENSUS_SERVER = false;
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

export type GliaSort = '' | 'one' | 'several' | 'none';
export const GLIA_SORTS: { key: Exclude<GliaSort, ''>; label: string }[] = [
  { key: 'one', label: 'One glia' },
  { key: 'several', label: 'Several glia' },
  { key: 'none', label: 'Not a glia' },
];

/** The how to's first lines (Ames 2026-12-18: "the first step is tagging that
 *  something is glia. Once you mark it as glia, then it will be sent to players
 *  as stage 2, which is separating the glia, not proofreading"). */
export const GLIA_CENSUS_HOWTO_LEAD = '<b>Stage 1 is tagging:</b> is this segment a glia? Once you mark it as glia, it goes to players for <b>Stage 2</b>, separating the glia. New to glia? <a href="#" data-nge-action="glia-tutorial">Take the tutorial</a>.';
/** The how to (admins edit it in the game, howto.glia_census). */
export const GLIA_CENSUS_HOWTO_LINES = [
  '<b>Look at it in 3D.</b> A glia is one column, covered in little barb-like projections. <a href="#" data-nge-action="see-glia">See a glia</a>.',
  '<b>One glia, several, or not a glia?</b> Big ones are often several glia fused together. <a href="#" data-nge-action="see-glia-fused">See glia fused together</a>.',
  '<b>Mark each trunk.</b> Put the crosshairs in a trunk and press <b>Add trunk at crosshairs</b>. Fused glia get one point per trunk.',
  '<b>Not a glia?</b> Pick what kind of cell it is.',
  '<b>Press Submit.</b> No merging, cutting or proofreading here.',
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
