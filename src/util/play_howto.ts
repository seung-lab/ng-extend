/**
 * Every mode's "How it works": the full instructions box (QuestInstructions),
 * the same one each mode's own tab opens, with the same words, picture and
 * edit keys, so an admin's edit shows in both places. The Play window opens
 * it from a row's How it works (Ames 2026-12-15: "the full screen pop-up
 * explaining what each one is ... not this crappy fold out").
 */
import { QUEST_KEY, QUEST_V2, QUEST_TITLE, QUEST_V2_TITLE, QUEST_LEAD, QUEST_V2_LEAD, QUEST_GUIDE_URL, QUEST_VIDEO_URL } from '../annotation_quests';
import { getDatasetCaveConfig, isRegisteredDataset } from '../config';
import { BK_TITLE } from './fragment_focus';
import imgQuest2 from '../images/cilia-quest2-annotated.jpg';
import imgRetinaBipolar from '../images/retina-bipolar-cell.jpg';
import imgFragments from '../images/lost-fragments-banner.jpg';

/** Cilia Quest 2's steps (shortened, Ames 2026-12-06). */
export const QUEST_V2_STEPS: string[] = [
  `Press <b>Start Playing</b> and Pyr gives you a cell, with the model's <b>Predicted centrioles</b> in light blue. New here? <a href="#" data-nge-action="tutorial">Try Cilia Quest Training</a> first.`,
  'Pyr flies you to each prediction. Choose <b>Basal body</b>, <b>Daughter</b>, <b>Unspecified Centriole</b> (a centriole, but not clear which) or <b>Not a centriole</b>.',
  'The <b>basal body</b> is attached to the cilium. The <b>daughter centriole</b> is the other one, deeper in the cell. <a href="#" data-nge-action="difference">See both on a real example</a>.',
  'If the model missed one, mark it yourself in the Basal body or Daughter centriole layer.',
  `Trace the cilium in <b>Cilium centerline</b>: hold <b>Ctrl</b> and click along it, then press <b>Enter</b>. No cilium to see? <a href="#" data-nge-action="examples">Here's a reference</a>.`,
  'Press <b>Submit</b> and choose a cilium status. You can hold three cells at a time. <b>Release</b> sends one back.',
];
/** Cilia Quest 2's own picture: cell F12041, the model's two predictions,
 *  a player's basal body and daughter centriole on them, and the cilium. */
export const QUEST_V2_IMAGE = imgQuest2;
export const QUEST_V2_IMAGE_ALT = 'A Cilia Quest 2 cell: two light blue predicted centrioles, one confirmed as the basal body and one as the daughter centriole, and the traced cilium';
export const QUEST_V2_LEGEND = [
  { name: 'Predicted centrioles', color: '#7ecaff' },
  { name: 'Basal body', color: '#f5d142' },
  { name: 'Daughter centriole', color: '#e06060' },
  { name: 'Cilium centerline', color: '#7CFFB2' },
];
/** The first Cilia Quest's steps as the lab wrote them (Celia, 2026-10-13). */
export const QUEST_STEPS: string[] = [
  '<b>Claim</b> a cell. Its view opens with three annotation layers: <b>Basal body, Daughter centriole, and Cilium centerline.</b>',
  `New to Cilia Quests? <a href="#" data-nge-action="tutorial">Try Cilia Quest Training</a>: it walks you through a real example and checks your marks. ` +
    `Use <a href="${QUEST_GUIDE_URL}" target="_blank" rel="noopener">this guide</a> to learn how to locate and annotate cilia.` +
    (QUEST_VIDEO_URL ? ` Check out this <a href="${QUEST_VIDEO_URL}" target="_blank" rel="noopener">training video</a> as well!` : ''),
  `Find the cilium, an appendage that projects from the cell's soma. Annotate its centerline, basal body, and daughter centriole in each of their respective layers. For the centerline, hold <b>Ctrl</b> and click along the cilium, then press <b>Enter</b>.`,
  `Some cells will not have a visible cilium. You may still be able to find their internal basal body and daughter centriole. <a href="#" data-nge-action="examples">Here's a reference</a> for a variety of cilia states you may encounter.`,
  'Press <b>Submit</b>, and choose a cilium status from the list. The lab will receive your view as a share link.',
  'You can hold three cells at a time. <b>Release</b> will send your cell back to the queue.',
];
/** Lost Fragments (short, Ames 2026-12-09). Admins edit it in the game (howto.lost_fragments). */
export const FRAGMENT_HOWTO_LINES = [
  '<b>Fix splits and merges.</b> Cut off what belongs to other cells and merge in missing pieces.',
  '<b>Check every end.</b> Follow each branch to its tip and extend any that stop short.',
  '<b>Crosshairs.</b> Put the crosshairs in the thickest dendrite, or the soma, then press Use crosshairs.',
  '<b>Part of it belongs to another cell?</b> Cut it off and leave it. You do not need to proofread the other cell. Never delete anything.',
  'After 5 fragments, Pyr stops asking you to tick 1 and 2.',
];
export const FRAGMENT_HOWTO_IMAGE = imgFragments;
export const FRAGMENT_HOWTO_IMAGE_ALT = 'Blue cubes tumbling apart with gold neuron branches running through them';

/** The props QuestInstructions takes. */
export interface HowToProps {
  lead?: string; steps: string[]; kicker?: string; title?: string;
  leadKey?: string; stepsKey?: string; imageKey?: string; image?: string; imageAlt?: string;
  legend?: { name: string; color: string }[]; banner?: boolean; circuit?: boolean; tall?: boolean;
}

/** A quest's box, as its Cell Library tab shows it. */
export function questHowTo(quest: string): HowToProps {
  if (quest === QUEST_V2) {
    const k = (part: string) => `quest.${QUEST_V2}.${part}`;
    return { lead: QUEST_V2_LEAD, steps: QUEST_V2_STEPS, kicker: QUEST_V2_TITLE, title: 'How to do a Cilia Quest 2',
      leadKey: k('lead'), stepsKey: k('steps'), imageKey: k('image'), image: QUEST_V2_IMAGE, imageAlt: QUEST_V2_IMAGE_ALT, legend: QUEST_V2_LEGEND };
  }
  return { lead: QUEST_LEAD, steps: QUEST_STEPS, kicker: QUEST_TITLE };
}

/** Lost Fragments' box; B/K Dendrites is the same work with its own name on top. */
export function fragmentHowTo(bk = false): HowToProps {
  return { kicker: bk ? BK_TITLE : 'Lost Fragments', title: 'How to rescue a Lost Fragment',
    steps: FRAGMENT_HOWTO_LINES, stepsKey: 'howto.lost_fragments', imageKey: 'howto.lost_fragments.image',
    image: FRAGMENT_HOWTO_IMAGE, imageAlt: FRAGMENT_HOWTO_IMAGE_ALT, legend: [], banner: true, circuit: true };
}

export const RETINA_BIPOLAR_IMAGE = imgRetinaBipolar;
export const RETINA_BIPOLAR_IMAGE_ALT = 'A bipolar cell from the Retina dataset: the cell body at the top, one long stalk, and its branches spread at the bottom';

/** Mapping on a dataset: the Cell Library's "How to map a cell" box, or null
 *  where the dataset has no steps of its own. */
export function mappingHowTo(dsName: string | undefined | null): HowToProps | null {
  if (!dsName || !isRegisteredDataset(dsName)) return null;
  const cfg = getDatasetCaveConfig(dsName);
  const registered = true;
  if (!cfg.howToSteps) return null;
  return {
    kicker: 'Cell Library', steps: cfg.howToSteps,
    title: (registered && cfg.howToTitle) || 'How to map a cell',
    stepsKey: mappingHowToKey(dsName), imageKey: mappingHowToKey(dsName) + '.image',
    image: /retina/i.test(dsName || '') ? imgRetinaBipolar : '', imageAlt: RETINA_BIPOLAR_IMAGE_ALT, legend: [],
  };
}
export function mappingHowToKey(dsName: string | undefined | null): string {
  return getDatasetCaveConfig(dsName || undefined).howToKey || ('howto.' + (dsName || 'dataset').toLowerCase().replace(/[^a-z0-9_.-]/g, '_')).slice(0, 64);
}
export { QUEST_KEY };
