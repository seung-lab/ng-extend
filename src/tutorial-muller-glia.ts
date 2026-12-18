/**
 * Tutorial 16 : Müller Glia Proofreading
 * --------------------------------------------------------------
 * Nseraf's guide to proofreading Müller glia (EyeWire forum, 2026-12-12,
 * "Proofreading Muller Glia Tutorial", thread 2370), made into a tour of his
 * own finished cells (Ames 2026-12-14: "Nseraf wrote this, let's get it up
 * (and make whatever mods you think)").
 *
 * What changed from the forum post:
 *   - every example that can be a real cell is one, in 3D: the cells Nseraf
 *     listed as finished, and for the mistakes, the same cells as they were
 *     just before his first edit (CAVE change log, 2026-12-14). The buttons
 *     on a card load the older version beside the finished one;
 *   - his screenshots stay where a still picture says it better (the faint
 *     border in 2D, his split points);
 *   - KrzysztofKruk's reply in the thread (no synapses on a glia's walls) is
 *     in the neuron or glia card;
 *   - the journal diagram and the general glia biology are left out.
 *
 * NOTHING IS EDITED: it is a tour, like Meet the cells (dataset_tour_kit.ts).
 * No Achievement. Started from the menu, under Quests.
 */
import { Step } from "./store-pyr";
import { makeCellTour, VIEW_SIDE, type TourCell } from "./dataset_tour_kit";
import imgHero from "./images/glia-tutorial/hero.jpg";
import imgCarpet from "./images/glia-tutorial/carpet.jpg";

export const MULLER_GLIA_TUTORIAL = 16;

const THREAD = 'https://forum.eyewire.org/t/proofreading-muller-glia-tutorial/2370';

/** Finished Müller cells, all proofread by Nseraf and current on 2026-12-14.
 *  Boxes are mesh bounds in micrometres. */
const DONE = '#67f5cb';     // the finished cell
const BEFORE = '#8a93a6';   // the same cell before Nseraf's edits
const SECOND = '#5fb4ff';   // a second cell in the same view

// Two Müller cells that came out of one segment: before Nseraf's first edit
// both were 720575940542676088.
const PAIR_A = '720575940555351127';
const PAIR_A_BOX = { min: [473.3, 854.9, 5.6], max: [497.6, 875.6, 82.6] };
const PAIR_B = '720575940560799910';
const PAIR_B_BOX = { min: [465.2, 851.1, 5.0], max: [488.4, 878.1, 82.6] };
const PAIR_FUSED = '720575940542676088';
const PAIR_FUSED_BOX = { min: [465.2, 835.7, 4.9], max: [512.4, 890.7, 82.6] };

// A Müller cell that came with a big mat of other pieces under its feet.
const CARPET_DONE = '720575940566778269';
const CARPET_DONE_BOX = { min: [989.3, 846.6, 16.8], max: [1011.4, 885.9, 82.6] };
const CARPET_BEFORE = '720575940575680015';
const CARPET_BEFORE_BOX = { min: [980.7, 820.4, 15.4], max: [1016.4, 927.5, 82.6] };

// A clean one for the checklist.
const CLEAN = '720575940558181684';
const CLEAN_BOX = { min: [797.2, 752.7, 13.2], max: [825.6, 786.8, 82.6] };

// A neuron for comparison: a bipolar cell 60 micrometres from CLEAN
// (eyewire_ii_cell_type_v2, current on 2026-12-14).
const NEURON = '720575940564483684';
const NEURON_BOX = { min: [766.7, 711.1, 34.8], max: [787.3, 735.0, 82.6] };

// Nseraf's other glia (his second post): a microglia, tagged so in
// eyewire_ii_cell_type_v2. It sits beside PAIR_A and PAIR_B.
const MICROGLIA = '720575940575437636';
const MICROGLIA_BOX = { min: [454.8, 838.0, 5.2], max: [490.5, 878.5, 28.8] };


// ── Marks, computed from the meshes (2026-12-18) ─────────────────────────
// Side branch tips on CLEAN, the farthest point from the stalk in each band
// of depth; each arrow runs 6 micrometres in from outside.
const BRANCH_ARROWS: [number[], number[]][] = [
  [[51651, 48287, 739], [51313, 48287, 739]],
  [[49458, 47564, 787], [49796, 47564, 787]],
  [[51976, 48356, 1067], [51638, 48356, 1067]],
  [[49622, 47922, 1039], [49959, 47922, 1039]],
  [[51758, 48626, 1404], [51421, 48626, 1404]],
  [[49972, 47949, 1503], [50310, 47949, 1503]],
];
// Down each stalk of the fused pair: the middle of each cell at seven depths,
// only where that cell was already part of PAIR_FUSED (PAIR_B gained its top
// by a later merge), snapped onto its own mesh (PAIR_A red, PAIR_B blue).
const SPLIT_RED = [[30643, 54374, 298], [30601, 54051, 555], [30262, 53877, 830], [30208, 54045, 1077], [29968, 53973, 1352], [30067, 53974, 1618], [29999, 54106, 1877]];
const SPLIT_BLUE = [[30071, 54250, 298], [29897, 53768, 564], [29740, 53830, 815], [29673, 53799, 1084], [29561, 53747, 1340], [29722, 53526, 1621], [29761, 54016, 1881]];
// Where PAIR_A and PAIR_B touch, read from the segmentation itself (agglomerated
// at 32 nm): the section with the most shared border, two contacts 8 um apart.
const BORDER_AT = [29860, 53962, 1338];
const BORDER_DOTS = [[29612, 53806, 1338], [30108, 54118, 1338]];

// A finished glia and a neuron wire cut off it (split 2016560, 2026), as the
// piece was the moment it came off.
const WIRED = '720575940559135872';
const WIRED_BOX = { min: [691.1, 868.6, 14.2], max: [707.4, 893.8, 82.6] };
const WIRE = '720575940565405431';
const WIRE_BOX = { min: [548.8, 877.0, 50.2], max: [801.3, 981.5, 63.5] };

const CELLS: TourCell[] = [
  // ── Stage 1, as in Glia Quest: is it a glia? ─────────────────────────────
  {
    title: "Stage 1: Neuron or glia?",
    text: `A **neuron** (gold) carries signals, so its branches are smooth wires. A **Müller glia** (green) looks after the neurons around it: one thick stalk, frilly all the way down.

Glia make no synapses, so neither side of a glia's wall has one (a tip from KrzysztofKruk).`,
    ids: [NEURON, CLEAN], color: DONE,
    colors: { [NEURON]: '#f5b84a', [CLEAN]: DONE },
    min: [0, 1, 2].map(i => Math.min(NEURON_BOX.min[i], CLEAN_BOX.min[i])),
    max: [0, 1, 2].map(i => Math.max(NEURON_BOX.max[i], CLEAN_BOX.max[i])),
    view: VIEW_SIDE,
  },
  {
    title: "Stage 1: Not every glia is a Müller cell",
    text: `This is a **microglia** (pink): small and bushy, low in the Retina. **Astrocytes** spread out flat, like stars.

A Müller cell stands up through the whole Retina, top to bottom.`,
    ids: [MICROGLIA, PAIR_A], color: '#ff5fb0',
    colors: { [MICROGLIA]: '#ff5fb0', [PAIR_A]: DONE },
    min: [0, 1, 2].map(i => Math.min(MICROGLIA_BOX.min[i], PAIR_A_BOX.min[i])),
    max: [0, 1, 2].map(i => Math.max(MICROGLIA_BOX.max[i], PAIR_A_BOX.max[i])),
    view: VIEW_SIDE,
  },
  // ── Stage 2, as in Glia Quest: two glia stuck together ───────────────────
  {
    title: "Stage 2: Two glia in one",
    text: `Each Müller cell has exactly **one** stalk. Two stalks, or two sets of feet, means two cells stuck together.

These two came out of one segment.`,
    ids: [PAIR_A, PAIR_B], color: DONE,
    colors: { [PAIR_A]: DONE, [PAIR_B]: SECOND },
    min: PAIR_FUSED_BOX.min, max: PAIR_FUSED_BOX.max,
    view: VIEW_SIDE,
    more: [{
      label: "Show them before they were split",
      ids: [PAIR_FUSED], color: BEFORE, ...PAIR_FUSED_BOX,
    }],
  },
  {
    title: "Stage 2: Spot the second stalk",
    text: `This is how the AI gave them to us: one color, two stalks side by side, and two sets of feet. Drag to turn it.`,
    ids: [PAIR_FUSED], color: BEFORE, ...PAIR_FUSED_BOX,
    view: VIEW_SIDE,
  },
  {
    title: "Stage 2: Faint borders",
    text: `In 2D, the border between two Müller cells is usually **very faint**. Green on one side, blue on the other: the yellow dots sit where they touch.

Follow it slice by slice before you cut.`,
    ids: [PAIR_A, PAIR_B], color: DONE,
    slice: { at: BORDER_AT, scale: 0.9 },
    marks: [{ name: 'Border', color: '#ffe066', points: BORDER_DOTS }],
    colors: { [PAIR_A]: DONE, [PAIR_B]: SECOND },
    min: PAIR_FUSED_BOX.min, max: PAIR_FUSED_BOX.max,
    view: VIEW_SIDE,
  },
  {
    title: "Stage 2: Cut them apart",
    text: `Put **red** points down one stalk and **blue** points down the other, then cut. Still joined? Cut again with points in other places.

That's all Glia Quest asks. The rest of this tutorial is for anyone who wants to go further.`,
    ids: [PAIR_FUSED], color: BEFORE, ...PAIR_FUSED_BOX,
    marks: [
      { name: 'Red points', color: '#ff5c5c', points: SPLIT_RED },
      { name: 'Blue points', color: '#5c8cff', points: SPLIT_BLUE },
    ],
    view: VIEW_SIDE,
  },
  // ── Going further: proofreading a whole Müller cell (optional) ───────────
  {
    title: "Going further: a whole Müller cell",
    text: `Proofreading a whole glia is hard, and nobody has to. If you'd like to try, here is Nseraf's checklist.

**Top to bottom:** its **cell body** near the top, its **feet** spread out at the bottom.`,
    ids: [CLEAN], color: DONE, ...CLEAN_BOX,
    view: VIEW_SIDE,
  },
  {
    title: "Going further: side branches",
    text: `The stalk is never bare. Small side branches stick out from it at right angles, top to bottom.

The red arrows point at a few. They are too fine for clean borders, so leave them as they are unless they belong to another cell.`,
    ids: [CLEAN], color: DONE, ...CLEAN_BOX,
    marks: [{ name: 'Side branches', color: '#ff5c5c', lines: BRANCH_ARROWS }],
    view: VIEW_SIDE,
  },
  {
    title: "Going further: no neurons",
    text: `Pieces of **neurons** get merged in. They look like smooth wires leaving the stalk: a dendrite or an axon. Cut them off.

The gold wire was cut off this green glia.`,
    ids: [WIRED, WIRE], color: DONE,
    colors: { [WIRED]: DONE, [WIRE]: '#f5b84a' },
    // Framed on the glia: the wire runs on off the screen.
    min: [WIRED_BOX.min[0] - 30, WIRED_BOX.min[1] - 10, WIRED_BOX.min[2]],
    max: [WIRED_BOX.max[0] + 30, WIRED_BOX.max[1] + 10, WIRED_BOX.max[2]],
    view: VIEW_SIDE,
  },
  {
    title: "Going further: no carpet",
    text: `At the bottom, the feet often come with a **carpet**: glia endings and the edge of the volume, with no clear borders. Always cut it off.

This finished cell came with extra pieces at its feet. Press the button to see it before.`,
    image: imgCarpet, imageTall: true, imageAlt: "A Müller glia in 3D standing on a wide blue carpet (Nseraf)",
    ids: [CARPET_DONE], color: DONE, ...CARPET_DONE_BOX,
    view: VIEW_SIDE,
    more: [{
      label: "Show it before it was cleaned up",
      ids: [CARPET_BEFORE], color: BEFORE, ...CARPET_BEFORE_BOX,
    }],
  },
];

export const steps: Step[] = makeCellTour({
  name: 'muller-glia',
  layerMatch: 'stroeh_mouse_retina',
  voxelUm: [0.016, 0.016, 0.040],
  stage: {
    dimensions: { x: [1.6e-8, 'm'], y: [1.6e-8, 'm'], z: [4e-8, 'm'] },
    position: [50000, 53000, 1100],
    projectionScale: 40000,
    projectionOrientation: VIEW_SIDE,
    layout: '3d',
    layers: [
      { type: 'image', source: 'precomputed://gs://stroeh_sem_mouse_retina2/image/v2', name: 'em' },
      {
        type: 'segmentation',
        source: {
          url: 'graphene://middleauth+https://minnie.microns-daf.com/segmentation/table/stroeh_mouse_retina',
          subsources: { default: true, mesh: true, graph: true },
          enableDefaultSubsources: true,
        },
        name: 'stroeh_mouse_retina',
        segments: [],
      },
    ],
    showSlices: false,
  },
  cells: CELLS,
  welcome: {
    title: "Proofreading Müller Glia",
    hero: imgHero,
    heroAlt: "A finished Müller glia from the Retina in 3D: one tall stalk with feet at the bottom",
    heroWhole: true,
    nextLabel: "Show me",
    paragraphs: [
      'Müller glia are the Retina\'s support cells. This tutorial follows Glia Quest: first, is it a glia? Then, cut apart two glia stuck together.',
      'Proofreading a whole glia is optional, and comes last.',
      `This guide is by <strong>Nseraf</strong>, and every cell in it is one he proofread. <a href="${THREAD}" target="_blank" rel="noopener">Read his post</a>.`,
    ],
  },
  finale: {
    title: "Bag it and tag it",
    text: `Going further? Check all four, then mark it complete:

1. Runs top to bottom
2. Only one stalk
3. No neurons
4. No carpet

It won't look as neat as a neuron, and that's fine. Thank you, Nseraf!`,
    view: VIEW_SIDE,
    pointAtCellLibrary: false,
  },
});
