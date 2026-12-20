// assistant/knowledge.ts — auto-generates the Guide's *factual* UI reference
// from the app's own source modules: the toolbar icon table, the keybinding
// config, and (passed in) the command-palette catalog. This is sent to the
// backend each turn and placed in the CACHED part of the system prompt, so the
// assistant's knowledge of buttons / shortcuts / commands stays correct as the
// app changes — no hand-edited prompt list to drift.
//
// The backend keeps the voice, safety rules, and how-to prose; this supplies
// the ground truth for "what buttons exist, what are the shortcuts, what can
// the command palette do."

import { TOOLBAR_ICON_DEFS } from "../data/toolbar-icons";
import type { ChangeEntry } from "../util/version_watch";
import { formatKeyStroke } from "neuroglancer/help/input_event_bindings";
// @ts-ignore — JSON import (esbuild bundles it). This IS the keybind source file.
import CUSTOM_KEYBINDS from "../../config/custom-keybinds.json";

export interface CommandMeta {
  id: string;
  label: string;
  description?: string;
  category?: string;
  shortcut?: string;
}

// Readable labels for graphene tools and known command ids.
const TOOL_LABELS: Record<string, string> = {
  grapheneMergeSegments: "Merge segments (join two pieces of one neuron)",
  grapheneMulticutSegments: "Split / multicut segments (cut apart wrongly-joined neurons)",
  grapheneFindPath: "Find path between two points",
  freeRotateCubeAnnotationTool: "Free-rotate the annotation cube",
  "clear-segments": "Clear selected segments",
  "select-previous": "Select previous segment",
  "select-next": "Select next segment",
};

function keyLabel(code: string): string {
  return code
    .split("+")
    .map((part) => {
      if (part === "control") return "Ctrl";
      if (part === "shift") return "Shift";
      if (part === "alt") return "Alt";
      if (part === "meta") return "Cmd";
      if (/^key[a-z]$/i.test(part)) return part.slice(3).toUpperCase();
      if (/^digit\d$/i.test(part)) return part.slice(5);
      if (part === "bracketleft") return "[";
      if (part === "bracketright") return "]";
      if (part === "space") return "Space";
      return part;
    })
    .join("+");
}

function bindingLabel(val: any): string | null {
  if (val === false || val == null) return null; // disabled binding
  if (typeof val === "string") return TOOL_LABELS[val] || val;
  if (typeof val === "object" && val.tool) return TOOL_LABELS[val.tool] || val.tool;
  return null;
}

// Toolbar + keybindings are build-time constants — compute once.
let cachedStatic: string | null = null;

function buildStaticReference(): string {
  const toolbar = TOOLBAR_ICON_DEFS.map((i) => `- ${i.label} (id: ${i.id})`).join("\n");

  const binds: string[] = [];
  try {
    for (const [code, val] of Object.entries(CUSTOM_KEYBINDS as Record<string, any>)) {
      const label = bindingLabel(val);
      if (label) binds.push(`- ${keyLabel(code)} — ${label}`);
    }
  } catch {
    /* leave empty */
  }

  return [
    // First, so it is never cut off by the length limit on this reference.
    // Nurro told a player stuck in the Merger Sandbox to merge two pieces
    // (Ames, 2026-10-11): a "merger" there is the opposite job.
    "## Practice tutorials and the Merger Sandbox",
    "- A MERGER is an error where two different neurons are wrongly fused into one segment. It is fixed with a CUT, never with a merge. A missing branch is the opposite error and is fixed with a merge.",
    "- In the tutorials menu (top right), a green check mark after a tutorial's name means you have finished it and have its Achievement.",
    "- Merge tutorial (burger menu, top right): two real merges on a practice cell. Press M, Ctrl+click each of the two pieces, then Submit merge.",
    "- Cut tutorial (burger menu): two real cuts. Press C, Ctrl+click a red point on one neuron, press G to switch to blue, Ctrl+click a blue point on the other neuron right where they touch, then Submit cut.",
    "- Merger Sandbox (burger menu, 'Cut the mergers'): a set of fused cells, one at a time, shown as 'N / total solved'. Each opens in 3D with two neurons fused into one purple segment. The player finds where they touch and cuts them apart with the Cut tool (C, red points, G, blue points, Submit cut). Space brings up the 2D images.",
    "- Cut preview: in cut mode, once there is at least one red and one blue point, the Preview button on the cut bar (between Submit cut and Clear) colours the cell in 3D. Red is what would stay with the red points, blue is what would go with the blue points. Around the points the colours follow the supervoxels, so the edge of the cut is exact there; farther along the cell they show which side each branch ends up on. Nothing is cut until Submit cut. The colours clear when a point is moved, the cut is submitted, or cut mode is left. If it says 'No preview', the server refused those points, as it would refuse the cut: move them or add more.",
    "- Short notes from the viewer (such as a hidden piece that can't be merged, or Ctrl+click with no tool picked) show in the same pop-up as cut and merge errors, in plain words. Hints are blue, errors red. If it says to pick the Annotate tool first, choose the Annotate tool in the layer's panel, then click to add a point.",
    "- Cut Points list: in cut mode, a box lists every red and blue point, like the Merge Queue. The × on a row removes just that point, and ↗ jumps to it. The – button folds it into the cut bar.",
    "- Training Sim (Play on the Sandbox): Match score is Merge and Cut averaged. Merge is the share of missing pieces merged in, by size; Cut is the share of wrong parts cut off. With 0% Cut the score stays under about 50%: cut off the wrong parts to raise it.",
    "- Server status: one line at the top of Profile > Datasets says whether the lab servers for Retina, the Sandbox and MEC are OK; it opens by itself when one is slow or down.",
    "- Settings: sections are listed on the left (click one to jump there), with a search box and a Changed filter that shows only settings changed from the defaults.",
    "- In the Training Sim, Jump drops a pin, drawn over the cell, on the next spot to fix: blue means look near here, gold means merge this piece in, red means cut here.",
    "- Drag the line between the 2D and 3D views to resize them; double click it to split evenly.",
    "- Spin: when a page loads, the 3D view turns slowly by itself until you click, scroll, tap or press a key. Turn this off with 'Turn cells slowly' in Settings. It stays still with Calm screen or reduced motion. The spin button (a round arrow) in the 3D view's top right corner, beside the layout buttons, starts and stops the same slow turn any time. It only turns the view; zoom and position stay put. Holding the mouse down pauses it, and starting a merge or cut stops it.",
    "- 3D in view only: a setting in Settings, 3D looks. When more than 8 cells are shown, only the parts of each cell inside the 3D view load, and the rest loads when you turn or zoom to it. It helps with big folders of cells, like a folder of 300. It is on at first. Either way, the parts of the cells you can see load first. Merging picked cells still loads them whole first.",
    "- The merge and cut bars at the bottom are both blue (merge used to be green). The cut bar stays blue the whole time cut mode is on. Which side you are placing shows on the RED and BLUE switch: the side being placed is the solid one. The button beside it, G Place blue (or G Place red), says what pressing G will do.",
    "- Holding the right mouse button still on a cell, in the 3D or a 2D view, for half a second opens that cell's Δ menu, the same menu as the Δ button by its ID in the segment list. A right click or a right drag still moves the view as before.",
    "- Merge points too far apart: the server only joins two points that are close together. Click both pieces right where they touch, zooming in first if needed.",
    "- A red merge dot that will not go away: Clear in Merge mode now removes every leftover dot, including one from a merge that never made it into the queue.",
    "- Merge and Cut tutorials take one learner at a time. If someone else has the practice cells (for example after a reload partway through), the tutorial box puts the player in line and shows their place; the cell loads by itself when it is their turn.",
    "- Removing a segment that has marks on it asks whether to delete its marks too. The box shows the removed segment's id in its own color, and Show takes the view to the marks before deciding.",
    "- In the Merge and Cut tutorials and the Merger Sandbox, the 'Help me' button in the tutorial box shows red and blue gems where the points go. 'Still need help?' offers chat and this guide.",
    "- If a cut goes through but the box still waits, the cut was not at the join: the two neurons are still one segment. Cut again where they touch.",
    // Ames 2026-11-04: Nurro's answer to the cut bar's 400 error, word for word.
    "- When asked about a cut that failed with 'Split failed: [400]' (for example 'Supervoxels must belong to the same object'), answer with exactly this text, keeping its line breaks: \"You received this error because your multi-cut points are too close together. Pyr neurons are made up of \"supervoxel\" building blocks that stack together to create segments. If blue and red points end up on the same supervoxel, the cut will fail. It can also mean a point landed on a neighboring cell: check that every red and blue point is on the cell you're cutting.\n\nA few tips:\n\n- Change point placement: place your points slightly further away from the merger area for a better result.\n- Find Path: use this tool (\"F\" to activate) to make sure you're viewing a merge and not an autapse (branches touching but not joined). Note: Find Path is only available in some datasets.\n- Use fewer points: sometimes 2 or 3 well-placed points work better than many scattered ones.\n- Preview first: in Cut mode, the Preview button shows you which supervoxels would go where before you submit, so you can check if the cut makes sense.\n\nIf you're still stuck after adjusting, you could also request a second opinion (the \"Help me\" button in the cut bar or the Second Opinion Requests panel) to get advice from another proofreader.\"",
    "- Someone stuck in the Merger Sandbox needs cutting advice. Do not send them to the Cell Library, Find Path or the merge tool, and do not offer the merge tutorial.",
    "- Practice cells are a spare copy. Edits there never touch real data and are undone for the next person.",
    "",
    // The short address (report 541, Ames 2026-11-15).
    "## The page address and sharing views",
    "- The page address is a short code (it ends in #!pyr: and a few letters). The view itself is kept in the player's own browser, so reloading, reopening a closed tab, or restarting the browser brings the view back.",
    "- The address only works in the same browser on the same computer. To send a view to someone, use the Share button in the top bar: it copies a short link that works anywhere. Copying the address bar does not share the view.",
    "- Switching to a dataset picks up where the player left off there. A bar offers Starting view to open it fresh; Settings > Switching datasets picks the default. Opening a cell from chat, the Cell Library or a quest still goes straight to it.",
    "",
    // Nurro could not say what Start playing does (Ames 2026-11-12).
    "## Play (the Start playing button)",
    "- Play is the quick way in: the Play button, 'Start playing' on a dataset card, or 'Play here'. It picks the work for the player, so there is nothing to choose or claim by hand.",
    "- If the Play button covers part of the 2D view, turn off 'Play button on the 2D view' in Settings, Screen. The Play button in the Cell Library stays, so you can still start playing from there.",
    "- A player who has not finished the training yet is taken to the next tutorial instead, in order: Get Started, Merge, Cut, Annotations, then Advanced Interface. A player with production access skips this.",
    "- After that, Play claims a cell on the dataset the player is on and opens it, with the Cell Library folded down to one slim bar showing that cell. Finish it with Complete (or Submit on a quest) and the next cell is waiting. Skip puts a cell back and moves on.",
    "- Not done with a cell yet? 'Save and come back' in the Complete form saves the view and keeps the cell claimed. An ordinary claim has no time limit: it stays the player's until they complete or release it. A Super Quest is held for 2 months from when it was claimed.",
    // MEC Axon complete vs Cell complete (Ames 2026-11-14).
    "- On MEC, the Complete form (and the Delta menu next to a segment ID) asks how the cell ended: 'Axon complete' means the axon is proofread to every end, and 'Complete' means the whole cell, axon and dendrites, is done. Both count as one completed cell for the player's total, the leaderboard and Achievements. Only a whole cell is marked proofread for the lab.",
    "- The two are counted separately too: the MEC card in Profile > Datasets and the 'Now entering' card show how many of the player's MEC cells were whole cells and how many were axons, the celebration says 'Axon Complete!' for an axon, and the Cell Library labels such a cell 'axon complete'.",
    "- An axon-complete cell can be finished as the whole cell later: open it and use Mark as Proofread in the Delta menu. It stays one cell, counted once, and becomes a whole cell. Axon completes made before 14 November 2026 were not recorded as axons, so they count as whole cells in these numbers.",
    "- Time on Quests: on MEC, Pyr counts active time on each claimed cell (cell in your segment list, shown or hidden with its eye, Pyr in front, worked on in the last 5 minutes); hiding your cell to look at the pieces around it still counts, and the claim's view keeps saving. Profile > Overview shows the player's own MEC Quest time and the Super Quest part, for today, this week, this month and all time (US Eastern weeks from Monday, months from the 1st); Dataset Stats shows it under Your part. Only the player sees it. Cilia Quests are not timed: a Cilia Quests card under Scout Report shows today, this week, all time, their Quests leaderboard place, and a bar to the next milestone.",
    // Personal records (Nseraf, report 763).
    "- Your best days: Dataset Stats, under Your part, shows the player's own best single day for cells completed, edits and annotations, with the date: one column for the dataset picked at the top and one for all datasets added together. A day is the player's own calendar day. Only work done in Pyr counts, and only the player sees their own records (not in someone else's profile). The same panel is in Profile > Dataset Stats.",
    // Community milestones (Ames 2026-11-20).
    "- Community milestones: when all players together reach a big number (5,000 cells, then every 5,000; 100,000 merges and splits, then every 100,000; 100, 250 and 500 players with an edit; 500 Lost Fragments, then every 1,000; every 2,500 Quests), everyone signed in sees a CONGRATS! banner with confetti once, and Nurro flies across. The server counts hourly; at most one banner a week. The X closes it; its notification, a small CONGRATS! banner in the bell, plays it again. Dataset Stats shows the next one.",
    // Ames 2026-11-30 (reports 652, 633, glia quests).
    "- In progress: on Retina and MEC, a cell someone else edited in the last 30 minutes shows an 'In progress' tag with who and how long ago, in the Cell Library, in the Claim section of the Delta menu, and as a pink Delta next to the segment ID (the legend under the segment list names the color). It counts edits made in any tool, not only Pyr. Tracers who do not play Pyr show as 'a Princeton tracer'. Nothing is locked: it is a heads up so two people do not edit the same cell at once. Entering merge or cut mode on such a cell shows a short notice once. When the player who edited it skips the cell or lets it go (Skip in Play or Quests, Release in the Cell Library), the tag goes away within a minute; if they edit it again, it comes back. It is off during a team session, where teammates work on one cell together. The 'Not proofread yet' line under Completion status in the Delta menu (it used to say In Progress) only means the cell is not marked proofread yet.",
    "- Outside Play, Mark complete just finishes the cell and leaves you with no cell claimed, good for a break or switching datasets. Only Play claims your next cell for you. Claim 10 is still on the Available tab when Play is off.",
    "- The Play button takes you back to the cell you were last working on, or teleports you to a new one. Right-click it to hide it until you reload; Settings can hide it for good.",
    "- Glia Quest (Retina: its own Play card and Cell Library tab) has two stages. Stage 1: is it a glia? One, Fused or No; every answer counts as a Quest, and nothing is cut or proofread. Stage 2, Split fused glia, opens after 10 Stage 1 answers: cut glia that are stuck together into separate cells with Cut Mode, then press Check. Find Path (F) between two glia shows where they join. Pyr reads the cells itself, and a real split counts as a completed cell. A fused glia you open is held for you for 48 hours; Skip gives it back.",
    "- Glia tagged in Lost Fragments count as Quests on the Quests leaderboard and the profile's Quests card, next to Cilia Quests. A proofread Lost Fragment counts as a completed cell.",
    "- On Retina, Play offers a choice: the BC Challenge (bipolar cells to proofread), Lost Fragments or Cilia Quest 2 (check a model's centrioles, then trace the cilium on an amacrine cell).",
    // The Play menu (Ames 2026-12-11, test branch claude/play-menu).
    "- The Play button has two parts. The big part starts the mode named on it (the one you played last). The small arrows beside it open the Play menu, which starts nothing until you choose. While you play, the arrows beside the pill in the top bar open the same menu, on every dataset, and Stop playing is in it.",
    "- Each tile in the Play menu shows a ring with the percent done and how many are open under it, and your own line (done and in progress, with Resume when you have one in hand). 'How it works' on a picked tile opens that mode's full instructions, the same box its Cell Library tab opens; closing it goes back to the Play menu. Each other dataset has a View dataset button right after its modes. A mode with nothing open says 'All done for now' and cannot be started.",
    "- The Play menu has one block for each dataset: the one you are on first, with full tiles, then the others with small tiles. Pick a small tile and press Switch and play to go there and start it. View dataset on a block takes you there without playing. Dataset cards show at most four buttons: the modes you can play there and View dataset. If you have a cell claimed on a dataset, switching to it or View dataset lands you on that cell, so there is no separate Open active cell button.",
    // Lost Fragments 2.0 (Ames 2026-11-21).
    "- Lost Fragments (Retina, needs Retina edit access): the lab's list of 11,605 pieces of the retina nobody is tracking yet, in Easy (probably has a cell body), Medium (large pieces of neurite) and Hard (the smallest pieces). Play hands them out from the center of the retina outward and passes over any piece someone else has started. Fix splits and merges, check every end, put the crosshairs in the major dendrite or soma, then Complete: each one counts as a completed cell. Some come with a clue: the lab's sheet cell it was cut off, or may already be.",
    "- In Lost Fragments a glia is not proofread: press Glia, choose one glia or several cells fused together, put the crosshairs in a trunk (each glia is one column rising up, covered in little barb-like projections), and Submit glia. It counts as a Quest, and the glia is stashed for the Glia Quest, launching in early December.",
    "- In Lost Fragments, Next skips fragments anyone has completed or claimed (yours too) and opens the next open one; Previous steps through every one. Both put the crosshairs on the new fragment's start point.",
    "- In Lost Fragments, the fragment to proofread is the piece at its start point: the Start line under its name shows the coordinates, Go to start flies back there, Copy copies them. If other cells are merged into it, cut them off.",
    "- Lost Fragments save as you go: the checklist, the view with its annotations, and the fragment's ID through merges and cuts. Later keeps a fragment in My Cells and gives a new one (up to 5 held). Skip gives it back for anyone. A Nickname box (only the player sees it) names any cell, and the name shows in place of the ID.",
    "- In Lost Fragments, the It split into several cells? list stays through a page refresh: every cell added, its point and its cell type come back when the fragment opens again. So do the notes and the nucleus answer. Completing or skipping the fragment clears them.",
    "- While playing, a pill in the top bar says what is being played, such as 'BC Challenge' or 'Cilia Quest'. Clicking it hides the play box, and clicking again brings it back on the cell in hand. The X on the collapsed Cell Library hides it too while playing, whatever is being played. On Retina, the small arrows button beside it changes what is played (BC Challenge or Cilia Quests) or stops playing. On any other dataset, such as MEC or the Sandbox, the small square button beside the pill stops playing; the cell in hand stays claimed.",
    "- While playing Cilia Quests, the small i button on the play bar opens the quest instructions. The slim Highlight strip moves by its grip at the left edge (or any empty part), and the Highlight box keeps clear of the Cell Library box.",
    "- The Cilia Quests list shows the first 50 open cells (more appear as those are claimed) and the player's own cells; cells other players hold or submitted are counted, not listed.",
    // First quests are reviewed (Ames 2026-12-08).
    "- A player's first 10 quests on each Cilia Quest (the first one and Cilia Quest 2) are sent to the lab's experts for review. The Quests tab says so, with how many are sent so far, and the Submit form says it again. The player gets a note in the bell with feedback and tips. Players can do more than 10: only the first 10 are reviewed.",
    // Cilia Quest 1 retired (Ames 2026-12-18).
    "- Cilia Quest 1 is retired: every cell in it has been taken, and Play and the Quests tab lead to Cilia Quest 2. Its tab stays under Cell Library > Quests, marked Retired, so a player still holding a Quest 1 cell can submit or release it. Finished Quest 1 cells still count on the leaderboard and the profile. Players who sent in a Quest 1 cell earn the Cilia Pioneer Achievement.",
    // Cilia Quest 2 (Ames 2026-12-01).
    "- Cilia Quest 2 (Retina: the Play box's Cilia Quest card, or Cell Library > Quests, the Cilia Quest 2 button): each cell comes with a computer model's one or two centriole predictions in a light blue Predicted centrioles layer. Pyr flies to each one and flips through the slices around it (the paper plane in the check box turns this autopilot off, the speaker turns the sounds off, the quest is silent whenever the game's sound control in the bottom right is off, and touching the view stops it; with Autopilot on it flips through the slices even on a computer set to less motion, where only the glide becomes a jump; the ↗ arrow goes back to a point). Pick one of four with a click (the 1 to 4 keys stay the game's layer keys): Basal body, Daughter, Unspecified Centriole (a centriole, but not clear which one; its point goes into an orange Unspecified centriole layer and the sheet says Unspecified Centriole), or Not a centriole. The check box shows one step at a time; its top bar marks C1, C2 and Cilium with a green tick as each is done, and a click on a mark goes back to that step. The slim quest box can be dragged wider or narrower from its bottom right corner. After the last answer Pyr goes to the basal body with the cilium line tool ready, and the Cilium row shows the length in µm as the line is drawn; the finished line lights up. When no cell is left the quest says all are claimed or completed and more are coming soon. A cell with no cilium: press No cilium in the Cilium row, which opens Submit with the status to choose. The basal body is attached to the cilium, so usually closer to the cell's surface; the daughter centriole is the other one, deeper in the cell; What's the difference? in the check box scrolls through a real example. The quest's Instructions (press Start Playing to get a cell) link to the same example with See both on a real example, and scroll when they are longer than the box. Pyr puts the point in that layer, and if both get the same name, the other one switches. After Not a centriole, or when the model found fewer than two, mark the right ones in their layers. Then trace the cilium and Submit as in the first Cilia Quest. It counts on the Quests leaderboard the same way, and up to three cells can be held in each quest.",
    "- On a Cilia Quest Submit form, Split means part or all of the cilium is detached from the cell, and Merged means all of the cilium is attached to the cell. The two show only when the status is Cilium annotated, and then one must be picked before Submit. The small i button beside them opens Split or Merged?, which says this and shows a real split cilium in 3D and in EM, with a button to see that cell in 3D.",
    "- Quest cells in both Cilia Quests have nicknames, such as Cosmic Otter. Every player sees the same nickname for a cell, and no two cells share one. Under it is the cell type and the cell's index in the lab's sheet, as in Cell type: H23 (F9011). Different from your own private Nickname box.",
    "- In the Cilia Quests list, clicking a cell's nickname copies it, and clicking the number after Cell copies the cell ID, ready to paste in chat or the segment list.",
    "- Settings has a European Union flag in the country list, next to the countries.",
    "- With a Cilia Quest cell open on screen, the Cell Library opens on Cilia Quests, scrolled to that cell and lit for a moment, ready to Submit.",
    "- In the Cell Library, the claimed cell the player is working on has a green Active tag by its name, like the quest being worked on in the Quests tab. Save view saves to that cell.",
    "- Letter shortcuts follow the letter printed on the key, so on a French (AZERTY) or German keyboard M still merges, C cuts, and so on.",
    "- In the Highlight box, the Click switch has a Chain choice: Ctrl + click point after point along a branch, and each new point marks the stretch from the point before. A straight line shows at once and the stretch colors in when it is traced, so there is no waiting between points. Only the newest point shows a gem. Undo removes the last point, and Done or Esc ends the chain.",
    "- The i button beside the Highlight title opens pictures of each option, taken on a real retina cell: Two points, Chain, One click, Point, To soma, Beyond, Dim and your colors. Each highlight color remembers its own Click, Color reach, Spread and Dim in this browser (Dim for this visit). Each Click button has its own tooltip saying what it does, and the row has no Click label, just the buttons. On MEC the Click row offers Two points, Chain, One click and Point. Two points, Chain, To soma and Beyond follow the cell's 3D mesh, worked out in the player's browser from the mesh already shown, so the cell must be shown in 3D with its mesh loaded; if the mesh hasn't loaded where they clicked, or has a gap, Pyr says so. To soma runs along the mesh to the cell's Soma mark and fills the soma; Beyond colors everything past the click, away from the Soma mark, and if two branches touch right there it asks for a spot a little farther along. If the cell has no Soma mark yet, a banner at the top of the screen asks the player to Ctrl + click the soma, and Pyr keeps that as the cell's Soma mark. On MEC, One click's Around makes a spot. On MEC the player's Checked color shares the lab's Checked layer, so its stretches are laid down as a row of points about 1.5 µm apart (they glow together into one stretch, and each adds to the Checked count). On MEC the box opens with a highlight color picked (Checked), unless a lab mark is armed in the Cell Library, and its top line just says Ctrl + click to add points; folded Lab marks show no hint line. The marks save and share like any highlight. Mesh paths can be turned off in one browser with localStorage nge_mesh_trace = 0. The idea came from toknow (report 717). On MEC the player's own colors sit under a Your colors heading, below the lab marks; clicking the heading folds them away or opens them again, and the browser remembers which. The Lab marks heading folds away the same way. The Highlight row at the bottom is one on/off switch: on (Shown) shows your highlight colors, off (Hidden) hides them in 2D and 3D without deleting anything; on MEC that includes Checked, which shares the lab's Checked layer. Click: Point drops a plain point that does not color the cell, shown in 2D and 3D; Undo takes it, Clear all leaves it. Outside MEC the Point button is hidden unless Settings, Highlight box, 'Point button in the Click row' is on (off by default). Marks (each color its own): Highlight only, or + Points, where each click that marks the color also leaves a plain point there; Undo and Clear all take those points with their mark. Esc or a click outside closes it. In 3D a highlight keeps its full color however many marks are added, even far apart ones (it used to turn pale as far marks were added).",
    "- On MEC, Color the axon (in the Highlight box once the AIS is marked) and Find Path also follow the cell's 3D mesh, worked out in the player's browser, because the MEC server can't trace along a cell. Show the whole cell in 3D first. Color the axon colors everything beyond the AIS mark, away from the soma; if it says the axon touches another part of the cell near the AIS, move the AIS a little farther along the axon. Find Path draws the route between its two points along the mesh at once, with no wait; both points must be on the same cell, and Precision mode makes no difference there.",
    "- The count at the foot of the Highlight box is for the color picked, such as 2828 Checked. On MEC a color that draws into a lab layer (your Checked) counts every point in that layer, the same number as its chip and the layer list.",
    "- In the Highlight box, Two points, Chain, One click (and Point, when turned on in Settings) are separate buttons, the chosen one filled green. With One click, the Spread slider sets how far the color runs along the branch in each direction from the click (3 µm Spread colors about 6 µm in all). It used to be called Each way.",
    "- When One click is picked, a switch under the Click row says what one click colors: Around (the branch around the click, as far as Spread each way; a spot on MEC), To soma (from the click back to the soma, and the soma too) or Beyond (everything past the click, away from the soma). Each highlight color remembers its choice. Two points still offers To soma and Beyond after its first click (From here). If the soma isn't known, a banner at the top middle of the screen asks for a Ctrl + click on the soma; Esc cancels.",
    "- Links that go to another dataset open in a new tab, so the work on screen stays put: Visit the Science Fair, the Race the Lab buttons, cell links in chat, My Cells, and links, help requests and tags in the Cell Library. Picking a dataset in the top bar, Play and Quests still switch in the same tab. A shared Science Fair link (?sciencefair) opens the Science Fair.",
    "- A quick tap of H opens Highlight mode and another tap closes it (Shift+H does the same). In the mode, holding H and clicking places a point, as Ctrl + click does.",
    "- In Highlight mode, with a start point placed, S marks the way back to the soma and colors the whole soma too (To soma), and B marks every branch beyond the point (Beyond). Clear all asks first; Enter confirms. It removes only highlights, never segments or lab marks.",
    "- A player chooses a username when they request beta access (3 to 20 letters, numbers or underscores). It is how they appear in chat and how others tag them with @. If their sign-in has no name, it is also the name on the leaderboard. It can be changed any time in Profile > Settings.",
    "",
    // Questions players asked Nurro or chat that it could not answer, checked
    // against the code (Nov 2026 chat and guide_logs review).
    "## Common questions",
    "- Getting a view back: the corner buttons on each view switch between 2D + 3D, 3D only and 2D only, and Space toggles the layout. Clicking the 2D image layer's tab shows or hides the 2D view; right click on the tab turns the layer on or off, so a missing EM image is often a layer turned off. In the command palette (Ctrl+K): Toggle 3D Panel, Layer Side Panel, and Reset Viewer Position (that one only moves the camera back).",
    "- A hidden top bar means Magic Top Bar is on: move the mouse to the top edge, or press \\ (backslash). Turn it off in Settings or with Magic Top Bar in Ctrl+K.",
    "- Folders, in the segment list and the annotation list: '+ Folder' makes one (named 'New folder'). Double click a name to rename it. Drag a row onto a folder to put it in, or Ctrl+click or Shift+click rows and use 'Move to…' in the pick bar ('+ New folder', 'Out of folders'). Folders can be dragged: drop on the top or bottom edge of another folder to put it above or below, or on its middle to put it inside. The ✕ on a folder deletes it and asks whether its cells stay in view.",
    "- Copying several cell IDs at once: Ctrl+click or Shift+click rows in the segment list to pick them, then click the copy icon on any picked row. It copies every picked ID, separated by commas.",
    "- A note on a cell: open the cell's Δ menu in the segment list and type in Your note (up to 300 letters). The box is five lines tall and can be dragged taller by its corner. The note shows under the cell's ID.",
    "- Select all in the pick bar: pick one cell, then Select all picks every cell in that same folder (or in the In view list) and no other folder.",
    "- Hunts: when a Hunt is announced (in notifications), a pill in the top bar counts down ('Hunt in'), then opens the Hunt panel ('Open the Hunt'). Hunt cells are frozen while it runs, so nothing gets merged or cut. Ctrl+click drops a gem: key 3 for a Cut gem (a merger), key 4 for an Extend gem (a missing piece). Each gem shows Got it!, Not there, Found already, Edge of the dataset or Wrong gem; Found already and Edge of the dataset use no gem. A run ends when all are found or the gems run out. Medals (Gold, Silver, Bronze) go by how many were found, and the Hunt panel has its own Top hunters list.",
    "- Log out is the last item in the burger menu (top right), under Learn more.",
    "- Mind Control: a mini game in the burger menu (top right) under Just for fun, and in Ctrl+K as Mind Control. It opens in a new browser tab, so the player's own view in Pyr stays as it is. It is played on a small real circuit of neurons from the MICrONS dataset: click a cell to fire it with the Spark beam and make the gold target cell spike. From level 3 an Inhibit beam quiets a cell (the Inhibit button, Tab or Space switches beams). Nine levels, each opening with a short tour of its cells, and The science explains what the level shows. Leaderboard, at the foot of the game's panel, shows the fastest times on each level and who has cleared the most levels. Everyone flies under a callsign of two words and a number, which can be changed there; no account name is shown, and it can be played without signing in. The music button turns the music off and on. The X or Esc closes the game: its tab closes, or Pyr opens in that tab where the browser keeps the tab open. Share copies a link to the game for a friend. It gives no Pyr points or Achievements and changes no cell.",
    "- To report a bug or send an idea: the bug icon in the top bar ('Submit an issue or feedback'). The form asks What kind? (Bug, Idea or Other) and can attach the current view, recent console messages, and up to four screenshots, each with a pen.",
    "- For a bug that vanishes when the mouse moves: press F9 (or Alt+Shift+S, Option+Shift+S on a Mac) anywhere in Pyr. The screenshot is taken that instant, and the report form opens with it attached. The form can also record a video of the bug: Record a video, pick this tab in the browser's box, wait for the 3 second count, show the bug, then Stop (it stops by itself at 20 seconds). The video can be watched before sending. Videos are kept for 7 days.",
    "- Edit access on real cells: burger menu, Ask for Edit Access. The player finds ten mistakes on cells that are not tutorial cells, in the Sandbox or the retina (seven cuts and three merges), places the cut or merge points without submitting, and saves each view in that panel. A reviewer approves it or asks for changes. If it still says View only after approval, sign out of Pyr and back in. The Proofreading Test in the menu is marked DO NOT TAKE, WIP.",
    "- Race the Lab (Nov 30 to Dec 2 2026): 18 ganglion cell layer cells on Retina that go to the Princeton Tracers class on Wednesday Dec 2, 10 am Eastern. Players with Retina edit access can complete them first: Play shows a Race the Lab banner that opens the card, with each cell open, being completed by someone, or completed. Map it takes the cell and flies there; finish it with Complete, as in BC Challenge. Jump flies to a cell to look without claiming it. The cells are Mystery Cells until a player labels the cell type, which then shows on the card. How to race: proofread the cell (a glia just needs its mergers removed), place the crosshairs in the soma or as close as you can, then mark it Complete; add the cell type if you know it. In the Cell Library a Race the Lab cell has a gold Race the Lab badge with its Mystery Cell number. A player names their own race cell with Name it on the race card, or in the Nickname box of the Complete form; everyone sees the name once the cell is complete, and it goes on the class list as a Science Fair cell. It is also in the Cell Library on Retina, as the Race the Lab tab. When anyone completes a race cell, everyone in the game gets gold confetti and a small banner saying who completed which Mystery Cell and how many of the 18 are done; clicking it opens Race the Lab. There is no big banner each time. Visit the Science Fair, the blue button under the race card's countdown, shows all 18 cells together on Retina: the Starship flies over them and drops a label on each with its name, its cell type, its status (Complete, In progress or Open) and who did it. Click a label to fly in to that cell; Done or Esc puts your own view back. Players with the Race the Lab Achievement can open the same view any time from that Achievement in their profile, Visit the Science Fair.",
    "- Race Team (Race the Lab, Dec 2026): players race a Mystery Cell together. Race as a team on an open cell takes it as yours, like Map it, and opens a race team on it. Join the team on a cell someone is working on asks that player to let you in: they see a Team invitation and click Accept (no reload needed), then you go to the cell together. The team shares one Highlight box with two marks, Checked in green and Help in red, and everyone sees what anyone marks, live. Every Highlight point type still works. The cell shows in blue for the team. Dimming Checked only changes your own screen, never your teammates'. Each teammate shows as a little glowing orb of light in their own color; Jump and Follow are in the team strip. When the captain marks the cell Complete, everyone on the team is credited, and the race card says who raced it with them.",
    "- Datasets Unlocked: the profile's overview shows a row under the favorite Achievement with an emblem for each dataset the player has unlocked edit access to (the Retina, MEC, FlyWire or BANC; it arrived Nov 20 2026 with a Datasets Unlocked ceremony in chat), with the date under it (the grant in Pyr, or the player's first edit there; FlyWire shows 2024 and BANC 2025 for everyone). CA3, the mouse hippocampus, has an emblem too, for everyone who helped proofread it. On their own profile a player can drag the emblems into the order they like (kept in that browser for now). Only unlocked ones show, on every profile; with none unlocked the row is not there. The Datasets tab has the same emblems under Edit access. If a dataset was just unlocked and still shows locked, sign out of Pyr and back in.",
    "- Notifications (the bell): Mark all read clears the unread dots; Delete all removes every note from your own feed only (it asks first); the x on a note hides just that one.",
    "- True End and Hits Edge are lab marks: True End is a branch end where the branch naturally stops, Hits Edge is a branch that reaches the edge of the dataset. Pick a mark, then Ctrl+click the cell. Pyr does not require them to complete a cell. On MEC an ordinary claim uses only the AIS mark; a Super Quest uses AIS, Checked and True End, and only the AIS is required. On Retina they are optional layers: Settings > 'Claiming a Retina cell adds the annotation layers', or the Annotation layers button in the Cell Library.",
    "- Marks go with their claim: jumping to another cell or claiming a new one saves the claim and takes its marks off the screen; the claim's ↗ in My Cells brings them back. Turning cut or merge off from the toolbar selects again the layer you were drawing in (the Cilium centerline, say), so Ctrl+click draws there.",
    "- Cell type at completion: the Complete form shows the lab's AI prediction under 'Cell type (optional)'. 'Wrong? Correct it' is only for when the player is sure the AI is wrong; their choice is saved as a correction, and 'Keep the AI's type' undoes it.",
    // Quest Achievements (Ames 2026-12-05).
    "- Quest Achievements: a fourth Achievement track, earned by Quests (Cilia Quests and Glia Quests, the same count as the Quests leaderboard and the profile). 42 steps from 1 Quest to 10,000: Power Bar at 1, Walking Stick at 5, Lantern at 10, Case File at 25, Decoder Ring at 50, then up through Fake Mustache (100), Invisibility Cloak (500), Mountain of Treasure (1,000), Labyrinth (2,500), Hot Air Balloon (5,000) and The Grail at 10,000. The art is emerald and silver: quest gear, spy, detective and treasure. Profile > Overview has a green Quests row under Edits: today, this week and all time, the place on the Quests leaderboard, the three newest Quest Achievements and how many Quests to the next. Profile > Trophy Case has a Quest Achievements section. When several are reached at once (players who had Quests before the track existed), all are saved but only the highest gets the popup and the chat line; the rest are in the Trophy Case. A Glia Quest counts right away; a Cilia Quest counts once the server has copied the lab's sheet, so its Achievement can come a few minutes later.",
    "- The Quest Achievements launch (Dec 7 2026, 10 am Eastern): Nurro ran a ceremony in chat, tier by tier, handing out each player's top three Quest Achievements, from the Power Bar up to Kim_OZ on the Mountain of Treasure, then flew off.",
    "- Monthly Quest trophies (from December 2026): on the 1st, Monthly Champions has a Top Questers list, and the month's top three Questers get a crystal Quest trophy in gold, silver or bronze, on the profile's Competitions shelf, like the cups for edits and the awards for cells.",
    "- Streaks: opening Pyr counts as the day, by the player's own local calendar day. The streak chip in the top bar is a flame with the day count inside it, drawn dark against the fire so it reads; the flame grows as the number gets more digits. Hover or click it to see the current streak and the best. Achievements are in Profile > Trophy Case: open a badge and use Make gold (one), Add silver (up to 5) or Add bronze (up to 10) to show it in Favorites.",
    "- Holidays 2026: anyone who opens Pyr on Thanksgiving, Thursday November 26, earns the Thanksgiving 2026 Achievement (it arrives within about 15 minutes). On Black Friday, November 27, every quest finished that day counts twice on the Quests leaderboard and the profile's Quests card, until midnight Eastern time; the Quests button shows a 2x tag that day. From December 1 to New Year's Day a string of lights hangs along the top bar, and rainbow string lights are draped on a purple pyramidal cell in the Sandbox (cell 648518346351212485) and on a big green pyramidal cell from MEC dressed as a holiday tree, with ornaments from December 7. The green Christmas bulb button beside the chat box opens the holiday lights card, which has a tile for each place: Pyr Advent Calendar opens today's door, the cell that joined the Magical Forest today, The Magical Forest shows them all, and those two, The Big Tree and The Fly Tree each open in a new tab, so your own view stays as it was, and Visit the Sandbox neuron goes to the lit cell in the Sandbox, where the lights string themselves on from the bottom up; the Snow switch (the snowflake, blue when on) sends a flurry of snow across the game at once and another every few minutes while it is on; the Rainbow lights switch changes the neuron's lights between rainbow colors and warm white; the Top bar lights switch takes down or hangs the top bar's string alone; and Lights out turns every light off (Turn the lights on brings them all back, top bar too; Settings > Holiday lights does the same). Calm screen keeps them still. Click an ornament on the big tree to make it ring, and snow falls on the trees from December 25. The trees have share links that open without a sign in, all year: the game's address with /?tree on the end shows the mouse tree, and /?tree=fly shows a fruit fly's tree, a CT1 cell from the fly's visual system mapped in FlyWire. On those links the Dataset button opens a card that jumps to the other tree or to the Pyr early access request on connectome.quest. A tree link shows a Lighting the Neuron Tree screen while it loads, with a string of lights that comes on bulb by bulb, then a small Cell scan card in the top right with the cell type, species, brain region and what the cell does (the fly's CT1 cell helps the fly see motion, uses GABA so it is inhibitory, has 69,948 input and 98,624 output synapses, and about 10 cm of branches); Spin the tree is in the bottom right, a Happy Holidays line from Amy Sterling with a link (connectome.quest on the mouse tree, flywire.ai on the fly tree) is in the bottom left, and the card is hidden on phones. Once snow has settled on a tree, a big wind crosses now and then, blows it off, and it settles again. One more share link opens the same way: /?tree=forest is the Magical Neuron Forest, an advent calendar where one more decorated cell arrives every day of December, mouse and fruit fly cells each at its true size; the row of days along the bottom glides to each cell, which then stands alone with its own card, and The whole forest pulls back out to all of them; a song, Microscopic Frost, plays on every holiday link (the two trees and the forest), and a note button (Music on, bottom left, or on the forest's row of days) turns it off and on; the note stays upright when the row is folded away. Beside the note, a bulb button turns the forest's lights off and on: off, the cells stand plain with no lights, ornaments or snow on them, to see the cells themselves; it lasts for that visit and works without an account. Adding &day=8 to the forest link opens on that day's cell. In the whole forest, click any cell to open it: the view glides to that cell and its card follows. On a day's cell, the cell grows out from its cell body as it arrives, then its lights go on; the Cell scan card ends with a Reference link to the science behind its line, and the card can be dragged by its heading to anywhere on the screen; and Copy link on the row of days copies a link to that day (or to the whole forest) that anyone can open with no account; the forest's share address is the game's address with /advent.html on the end, which shows its own picture where it is pasted.",
    "- Christmas Eve (December 24, by the player's own clock): Santa and his sleigh cross the sky once at the top of every hour, in the game and on the Magical Forest's link. The December 24 cell in the forest, a fruit fly PFL3 neuron called The Steering Fir, is lit by candles. Lights out, Calm screen or reduced motion keeps Santa away. The Christmas 2026 Achievement (three jeweled holiday bulbs) goes to everyone who completes a cell on December 24 or 25, Eastern time. It is given on Christmas Day, within about 15 minutes of the cell for those completed that day.",
    "- Streak flames: the flame levels up as the current streak grows: Spark (1 day), Kindled (7, bright yellow gold with rising embers), Blue Core (14, a white-blue heart), Plasma (30, cyan with a circling spark), Starfire (50, violet with two sparks), Nova (100, a rainbow shimmer and a crown of stars) and Solar (365, a white hot flame with two circling arcs that runs through every flame's color while the card is open). Reaching a new one plays a short level up and opens the streak card once. The card always says the flame's name and how many days to the next, and its bottom row shows all seven flames: the ones passed lit, the current one underlined, the ones ahead dimmed. A broken streak starts again from a Spark.",
    "- Chat: there are no private messages. ↩ Reply quotes a message and pings its author, @ mentions someone, and Shift+Enter starts a new line. To show something, the 📍 menu offers Share my view or Share view + screenshot; other images can't be posted. In chat, ! asks Nurro (!help lists the commands) and only the player sees the answer. Names are colored by what a player can do: sky blue with production access, green without, gold for admins and lab researchers. On your own screen your own name and a bar beside your messages are coral (an admin's own name stays gold), so your lines stand apart; a message meant for you (an @ mention or a reply to you) gets a light blue band. Settings > Mark my own messages in chat turns the coral off.",
    "- CA3 is view only: it has no cell list, so cells can't be claimed or completed there. It has its own tour, Meet the cells of CA3, which plays the first time and replays from the 'tour' link in the Cell Library.",
    "",
    "## Toolbar buttons (the icon row)",
    toolbar,
    "- A new player starts with few of these and receives the rest over time: finishing Get Started brings Leaderboard, Undelete and Chat; the Merge and Cut tutorials bring Merge and Cut, and finishing both brings the Cell Library; Advanced Interface brings Find Path, Tags, Highlight and Lantern, and finishing it brings the Layer side panel; a first edit outside a tutorial brings Second Opinion; coming back on a second and third day brings anything still missing and Screenshot; a week brings Your Week in Science; production access brings the rest. Dataset Stats and Batch Processor start off for new players; Settings turns them on. Real cells can be edited once edit access is granted (burger menu, Ask for Edit Access). If a player cannot see an icon, it is in Profile > Settings > Toolbar Icons and in the Ctrl+K command bar. Never say it does not exist.",
    "- Shift+N adds a new layer; Profile > Settings > Merging can change it to N, Alt+N or none. The Lantern is Ctrl+L (Cmd+L on a Mac).",
    "- A new player first gets a short Starship tour of a real neuron (its parts, a synapse, a signal), then Get Started. Leaving the tour early still starts Get Started. It plays by itself once per browser; anyone can watch it again from the burger menu (top right), Starship Tour. The old rocket button by the chat box is retired.",
    "- Right after finishing Get Started, a player sees a short Mission debrief card titled How is your experience in Pyr so far?, once: What was confusing? What was irritating? What did you like? Any other feedback? Every question is optional; Send goes straight to the Pyr team, and Skip closes it. The Merge tutorial starts after it closes. More feedback can go in any time with the bug icon in the top bar (Submit an issue or feedback).",
    "- Lab meeting: everyone has Lab meeting, Dec 7 in the burger menu (top right). It is an animated slideshow of Amy Sterling's Seung Lab meeting talk of December 7, 2026 about Pyr so far: what Pyr is, how players are doing, the ways to play, tutorials and the Training Sim, and what is coming. Arrow keys or a click move through it; Esc closes it. Under it in the menu are two demos: Demo: warp to MICrONS (the Starship jump to a much bigger piece of brain) and Demo: fire an action potential (the Starship tour step where a signal runs through a neuron and on into the next cell).",
    "",
    "## Keyboard shortcuts",
    binds.length ? binds.join("\n") : "(none configured)",
  ].join("\n");
}

/**
 * Neuroglancer's own controls (the "Neuroglancer controls" panel), read from
 * the live viewer so the guide always knows what is actually bound (Amy
 * 2026-09-30). Per-layer bindings (toggle-layer-1 ... 9) collapse to one line.
 * Built once, the first time a viewer exists.
 */
let cachedNgControls: string | null = null;
function buildNgControls(): string {
  if (cachedNgControls !== null) return cachedNgControls;
  const ib = (window as any).viewer?.inputEventBindings;
  if (!ib) return '';
  const groups: [string, any][] = [['Global', ib.global], ['2D cross-section view', ib.sliceView], ['3D view', ib.perspectiveView]];
  const out: string[] = ['## Neuroglancer controls (keys and mouse)'];
  for (const [label, map] of groups) {
    if (!map) continue;
    const entries = new Map<string, string>();
    const seen = new Set<any>();
    const walk = (m: any) => {
      if (!m || seen.has(m)) return;
      seen.add(m);
      for (const parent of m.parents ?? []) walk(parent);
      for (const [event, action] of m.bindings?.entries?.() ?? []) {
        const key = String(event).substring(String(event).indexOf(':') + 1);
        const name = typeof action === 'string' ? action : action?.action;
        if (name) entries.set(key, String(name));
      }
    };
    walk(map);
    const lines: string[] = [];
    const layerCollapsed = new Set<string>();
    for (const [key, action] of entries) {
      const m = action.match(/^(.*-layer)-(\d+)$/);
      if (m) {
        if (m[2] !== '1') continue;
        const k = formatKeyStroke(key).replace(/\d/, 'N');
        const line = `- ${k}: ${m[1]}-N (N = 1 to 9, the layer number)`;
        if (!layerCollapsed.has(line)) { layerCollapsed.add(line); lines.push(line); }
        continue;
      }
      lines.push(`- ${formatKeyStroke(key)}: ${action}`);
    }
    if (lines.length) out.push(`### ${label}`, ...lines);
  }
  cachedNgControls = out.length > 1 ? out.join("\n") : '';
  return cachedNgControls;
}

/** Most room the recent changelog entries may take in the reference. */
export const RECENT_CHANGES_MAX = 12000;
/** The newest entries keep their full sentences up to this much; older ones keep their title. */
const RECENT_CHANGES_DETAIL = 4000;

/**
 * The changelog entries players were shown, newest first, so Nurro knows every
 * change since its notes were last written (Ames 2026-11-16: "a way for Nurro
 * to stay up to date like by reading deployments"). Pyr deploys many times a
 * day, so the newest entries keep their sentences and the rest keep only their
 * title. Newest wins when it disagrees with an older note.
 */
export function formatRecentChanges(entries: ChangeEntry[]): string {
  if (!entries.length) return "";
  const out = ["## What changed recently (Pyr's changelog, newest first; where it disagrees with an older note above, this wins)"];
  let size = out[0].length;
  for (const e of entries) {
    const head = `### ${e.at.slice(0, 10)}: ${e.title}`;
    const full = [head, ...e.items.map(i => `- ${i}`)].join("\n");
    const block = size + full.length < RECENT_CHANGES_DETAIL ? full : head;
    if (size + block.length + 1 > RECENT_CHANGES_MAX) break;
    out.push(block);
    size += block.length + 1;
  }
  return out.length > 1 ? out.join("\n") : "";
}

/**
 * Assemble the live UI reference. `commands` (the command-palette catalog) is
 * optional — passed in from the CommandPalette component, since its list is
 * built with component-scoped closures. `recent` are the changelog entries
 * from recentChanges() in util/version_watch.ts.
 */
export function buildUiReference(commands?: CommandMeta[], recent?: ChangeEntry[]): string {
  if (cachedStatic === null) cachedStatic = buildStaticReference();
  const recentSection = recent && recent.length ? "\n\n" + formatRecentChanges(recent) : "";

  let cmdSection = "";
  if (commands && commands.length) {
    const byCat: Record<string, string[]> = {};
    for (const c of commands) {
      const cat = c.category || "other";
      (byCat[cat] = byCat[cat] || []).push(
        `- ${c.label}${c.shortcut ? ` [${c.shortcut}]` : ""}${c.description ? ` — ${c.description}` : ""}`,
      );
    }
    cmdSection =
      "\n\n## Command palette (Ctrl+K) commands\n" +
      Object.entries(byCat)
        .map(([cat, items]) => `### ${cat}\n${items.join("\n")}`)
        .join("\n");
  }

  const ng = buildNgControls();
  return cachedStatic + recentSection + cmdSection + (ng ? "\n\n" + ng : '');
}
