/**
 * Race the Lab (Ames 2026-11-30): 18 ganglion cell layer cells on Retina that
 * go to the Princeton Tracers (the 611 class) on Wednesday Dec 2. Until then
 * players can complete them first: "These cells need proofreading but the
 * proofreading manager is on vacation! Map as many as you can before she's
 * back on Weds and sends these off to the Princeton Tracers." A cell a
 * player completes is named for them, and goes on the class list's Science
 * Fair section (done in Pyr) instead of the list still to trace.
 *
 * `listed` is the ID Ames gave; `now` the cell at its soma point on Nov 30
 * (two had been split since); `point` the soma, in viewer voxels (16,16,40).
 * The tasks are proofreading_tasks rows with quest_category 'Race the Lab'
 * (supabase-race-the-lab.sql); until those exist, a test site shows a
 * preview with made-up progress.
 */
export const RACE_NAME = 'Race the Lab';
export const RACE_DATASET = 'stroeh_mouse_retina';
/** Wednesday Dec 2 2026, 10 am Eastern (Ames 2026-11-30): the cells go to the class. */
export const RACE_ENDS = Date.parse('2026-12-02T15:00:00Z');
export const RACE_FROM = Date.parse('2026-11-30T05:00:00Z');

export interface RaceCell { listed: string; now: string; point: [number, number, number]; }
export const RACE_CELLS: RaceCell[] = [
  { listed: '720575940543939803', now: '720575940543939803', point: [36307, 50527, 532] },
  { listed: '720575940547561989', now: '720575940547561989', point: [35025, 11985, 1328] },
  { listed: '720575940551273184', now: '720575940551273184', point: [8534, 29968, 992] },
  { listed: '720575940555194588', now: '720575940555194588', point: [18039, 34973, 399] },
  { listed: '720575940555284031', now: '720575940555284031', point: [17349, 19743, 1125] },
  { listed: '720575940556223824', now: '720575940556223824', point: [44743, 62772, 433] },
  { listed: '720575940557402717', now: '720575940557402717', point: [20894, 16268, 1109] },
  { listed: '720575940564814524', now: '720575940564814524', point: [43788, 63690, 494] },
  { listed: '720575940565178556', now: '720575940579089429', point: [44241, 61153, 444] },
  { listed: '720575940566257299', now: '720575940566257299', point: [7909, 29890, 971] },
  { listed: '720575940566297602', now: '720575940566297602', point: [8617, 64105, 1355] },
  { listed: '720575940568889887', now: '720575940568889887', point: [36517, 13213, 1183] },
  { listed: '720575940568957205', now: '720575940557412911', point: [20747, 19132, 864] },
  { listed: '720575940573402521', now: '720575940573402521', point: [32941, 36074, 308] },
  { listed: '720575940573817336', now: '720575940573817336', point: [44291, 9215, 1536] },
  { listed: '720575940574745689', now: '720575940574745689', point: [31387, 14452, 1025] },
  { listed: '720575940577376060', now: '720575940577376060', point: [17269, 20699, 1003] },
  { listed: '720575940584485629', now: '720575940584485629', point: [28946, 14650, 1087] },
];

/** A Race the Lab claim for the Cell Library to open as the working claim
 *  (Ames 2026-11-30: Map it left her Lost Fragment Active and "it's not clear
 *  which cell is my Race the Lab cell"). Taken by CellLibraryPanel. */
export const raceClaimToOpen = { taskId: 0 };

export function raceOpen(now = Date.now()): boolean { return now >= RACE_FROM && now < RACE_ENDS; }
