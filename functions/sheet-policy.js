'use strict';
const SOURCES = Object.freeze({
  // completeStatuses: the ways a cell can end, exactly as the sheet's Status
  // dropdown spells them (read from the sheet 2026-10-03: WIP, Complete,
  // Complete (cut off), Need Help, Not BC, Can't Complete; WIP and Need Help
  // are not endings). The Complete form sends one of these; nothing else is
  // ever written to Status. A source without the list writes plain Complete.
  // claimedStatus (Ames 2026-10-13): what Status says while a cell is claimed
  // and not yet complete, so a proofreader can see in the sheet which rows
  // are theirs to do. WIP, which the sheet's Status dropdown already has
  // (Celia), so nothing in the sheet had to change. It must match the option
  // character for character.
  stroeh_mouse_retina: {id:'10cPvkLYU5zGDe7AJ6SHjhMcfdqXyiPM4W4qgob2g70w', gid:37544110,
    completeStatuses:['Complete','Complete (cut off)','Not BC',"Can't Complete"], claimedStatus:'WIP'},
  pinky_nf_v2: {id:'1SdepJzadXMz5TC-5DFZxUyDJk7efEPP39HE0hmUAJjU', gid:0},
  // MEC (Ames 2026-09-28): no segment IDs in this sheet. Rows are found by
  // "Starting XYZ Coords", which the importer stores as the task's claim point.
  // Axon complete (Ames 2026-10-27): MEC players proofread the axon only. The
  // sheet's Status dropdown needs the option spelled the same.
  pni_mec: {id:'1cGit_jEzUa3idCqM0w_KRW4P42KKN9RnPK4Zafa9Nzw', gid:869365415, matchBy:'startcoords',
    completeStatuses:['Axon complete','Complete']},
});
/**
 * Annotation Quests (Ames 2026-10-12): a cell is annotated as a quest, apart
 * from being completed. Each quest is one sheet tab whose rows are cells with
 * a Start Link. The sheet's own "Input for Website" tab says what the game
 * does with each column: the Start Link is read; Cilium status and Cilium
 * split or merged? are chosen at submit from the sheet's own dropdowns;
 * Annotation share link, Date and Annotator Notes are written at submit;
 * Annotator Name is written at claim. Nothing else on the tab is touched.
 * The lists below are the sheet's dropdown options, character for character
 * (read from the sheet 2026-10-12); nothing else is ever written to them.
 */
const QUESTS = Object.freeze({
  retina_cilia: {
    id:'1CXRPE4rmH1SRQ3nqdyp9ULsMdQygJ-Ldjn3jN_jcqRU', gid:0, dataset:'stroeh_mouse_retina',
    title:'Cilia on starburst amacrine cells',
    statuses:['Cilium annotated','Cilium annotated (fixation artifact)','Need help','Need help: One centriole missing','No cilium','No cilium (BB & DC clear)','No cilium (BB & DC unclear; internal centriole pair)','No cilium (one centriole)','Skipped (low quality)'],
    splitMerged:['Split','Merged'],
    // How many cells a player may hold at once, claimed and not yet
    // completed (Ames 2026-10-13: "Limit should be 3").
    claimLimit:3,
  },
  // Cilia Quest 2 (Ames 2026-12-01): a model's centriole predictions, checked
  // by the player, then v1's marks and submit. Its rows are found by Index and
  // Soma Coords, never by a segment ID, which changes with edits. Columns are
  // matched whole ("Centriole 1" must not find "Centriole 1 correct"). The
  // dropdown options are the sheet's own (read 2026-12-01).
  // Since 2026-12-04 its cells are on the sheet's Main tab (Ames: "Yes, use
  // Main"): some 50,000 rows that Paul fills as predictions come in, so only
  // the rows with a "SegID used" are read (`sparse`, sheet-sync questGrid).
  // The first 27 cells stay where they were (`earlier`), read after Main, so
  // nobody's finished or claimed cell is lost.
  retina_cilia_v2: {
    id:'1PIhKmacqzo2cZeqda_e5cOp0PKDaBOrJ71OLc9vu8jk', gid:1045779050, earlier:[785542565], sparse:true, dataset:'stroeh_mouse_retina',
    title:'Cilia Quest 2: check the centriole predictions',
    statuses:['Cilium annotated','Cilium annotated (fixation artifact)','Need help','Need help: One centriole missing','No cilium','No cilium (BB & DC clear)','No cilium (BB & DC unclear; internal centriole pair)','No cilium (one centriole)','Skipped (low quality)'],
    splitMerged:['Split','Merged'],
    claimLimit:3,
    keyBy:'index',
    predictions:{correct:['Yes','No','unsure'], role:['The basal body','The daughter centriole','unsure']},
    columns:{
      segment:['segidused'], latest:['latestsegid'], index:['index'], soma:['somacoords'],
      cellClass:['cellclass'], cellType:['celltype'], startLink:['neuroglancerpredictionslink'],
      status:['ciliumstatus'], splitMerged:['ciliumsplitormerged'], link:['annotatedlink'],
      name:['checkedby'], date:['date','datemmddyyyy'], notes:['notes'], reviewStatus:['reviewstatus'],
      c1:['centriole1'], c2:['centriole2'], flag:['flag'],
      ok1:['centriole1correct'], ok2:['centriole2correct'], is1:['centriole1is'], is2:['centriole2is'],
      basal:['basalbodycoords'], daughter:['daughtercentriolecoords'],
      // Paul's order for handing cells out: the lowest number first (Ames
      // 2026-12-04). The column may be anywhere, or absent.
      priority:['priority','prio'],
    },
  },
});
/** The quest tab's columns, by header (letters and digits only, lower case). */
const QUEST_COLUMNS = Object.freeze({
  index:['index'], soma:['somacoords'], cellClass:['cellclass'], cellType:['celltype'], startLink:['startlink'],
  status:['ciliumstatus'], splitMerged:['ciliumsplitormerged'], link:['annotationsharelink'],
  name:['annotatorname'], date:['datemmddyyyy','date'], notes:['annotatornotes'],
  // The reviewers' Review status (functions/quest-review.js). Read for the
  // hold below and written once, "New Player", on a new player's submit.
  reviewStatus:['reviewstatus'],
});
/** Review statuses that hold a quest out of the player's counts (Celia
 *  2026-11-06: "hold quest count for any uncompleted cell review until the
 *  player completes it"): the reviewer sent it back and the player has not
 *  sent their update yet. Once they do ("Reviewed") it counts again. */
const REVIEW_HOLDS = ['Send Review','Review Sent'];
/** A player's first quests are marked for review (Celia 2026-11-06). */
const NEW_PLAYER_STATUS = 'New Player';
const NEW_PLAYER_QUESTS = 10;
const QUEST_ACTIONS = ['quest_list','quest_claim','quest_release','quest_submit'];
/** Header patterns for the column a row is matched on. */
/** Status values that mean "still being worked on": completing the cell
 *  replaces them. Any other existing Status is the sheet owner's and stays. */
const UNFINISHED_STATUSES = ['WIP','Need Help'];
/** A claim that is still open, in the Status column's own words. */
const OPEN_CLAIM_STATUSES = ['WIP'];
const SEGMENT_HEADERS = ['startseg','segmentid','segment','segid'];
const START_COORD_HEADERS = ['startingxyz','startingcoord','startcoord'];
const fail = (status,message) => {throw Object.assign(new Error(message),{status});};
const norm = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g,'');
function sourceFor(input) {
  if (!Object.hasOwn(SOURCES,input.dataset)) fail(400,'This dataset has no registered source sheet.');
  if (!/^\d{1,20}$/.test(String(input.segmentId))) fail(400,'Invalid segment ID.');
  if (!['claim','complete','coordinates','release','reopen'].includes(input.action)) fail(400,'Invalid sheet action.');
  return SOURCES[input.dataset];
}
/** Letters and digits only, lower case: "Krzysztof Kruk" and "KrzysztofKruk" are one name. */
const nameKey = v => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
/**
 * How the sheet already spells this player's name, if it does.
 * Pyr knows a player by the name from their sign in ("Krzysztof Kruk"); the
 * lab's sheet may hold the same name written another way ("KrzysztofKruk",
 * 4,461 rows). Writing Pyr's spelling made a second person in the sheet
 * (Krzysztof 2026-10-08). So: among the names already in the Proofreader
 * column, the ones that are this player's display name apart from spaces,
 * punctuation and capitals; the most used of those wins, the player's own
 * spelling on a tie. Never a different name: a username or a nickname in the
 * sheet is not matched. Returns '' when the sheet has no such spelling.
 *   existing  Proofreader values already in the sheet (repeats count)
 */
function sheetSpelling(displayName, existing) {
  const own = String(displayName ?? '').trim(), key = nameKey(own);
  if (!key) return '';
  const count = new Map();
  for (const raw of existing || []) {
    const v = String(raw ?? '').trim();
    if (v && nameKey(v) === key) count.set(v,(count.get(v)||0)+1);
  }
  let best = '', n = 0;
  for (const [v,c] of count) if (c > n || (c === n && v === own)) { best = v; n = c; }
  return best.slice(0,120);
}
function sheetValues(input, me, task, now) {
  sourceFor(input);
  if (!me || task?.assigned_to !== me.id || task.dataset !== input.dataset || task.segment_id !== input.segmentId) fail(403,'Only your own claimed cell can be synced.');
  if (!['assigned','in_progress','completed'].includes(task.status)) fail(409,'Claim this cell before syncing.');
  if (input.action === 'complete' && task.status !== 'completed') fail(409,'Complete this cell before syncing.');
  // Letting a claim go takes the player's name off the row again (Annkri
  // 2026-10-08: "after releasing a cell I am still marked as proofreader in
  // the sheet"). Sent just BEFORE the claim is released, while it is still
  // theirs. Only their own name is cleared, however the sheet spells it, and
  // only on a row that is not finished or waiting on a gamemaster.
  // Reopening a cell the player completed (sent just AFTER the claim is open
  // again): its finished Status goes back to WIP. Nothing is erased; the date,
  // final ID and link stay until the cell is completed again, and are then
  // replaced (see `whenReopened` below). Only on the player's own row.
  if (input.action === 'reopen') {
    if (task.status === 'completed') fail(409,'Reopen this cell before syncing.');
    const mine = [...new Set([me.sheet_name, me.display_name, me.username].map(nameKey).filter(Boolean))];
    const finished = SOURCES[input.dataset].completeStatuses || ['Complete'];
    return [[['status'],'WIP',{replaceValues:finished,requireName:mine,onlyReplace:true}]];
  }
  if (input.action === 'release') {
    if (task.status === 'completed') fail(409,'A completed cell keeps its proofreader.');
    const mine = [...new Set([me.sheet_name, me.display_name, me.username].map(nameKey).filter(Boolean))];
    return [
      [['proofreader','claimedby'],'',{clearIfName:mine}],
      [['datestarted','dateclaimed'],'',{clearWithName:true}],
      // The WIP goes with the name: a row left saying WIP with nobody on it
      // was never offered to anyone again.
      [['status'],'',{clearWithName:true,onlyValues:['WIP']}],
    ];
  }
  // The player's name as the sheet already spells it (see sheetSpelling), or
  // their display name. Nobody's name in the sheet is swapped for another one
  // (Ames 2026-10-08: "we don't want to replace their name in the sheet").
  const name = String(me.sheet_name || me.display_name || me.username || 'Player').slice(0,120);
  const coords = String(input.action === 'coordinates' ? input.coordinates || '' : task.soma_coords || '').trim();
  if (coords && !/^\[?\s*-?\d+(?:\.\d+)?[\s,]+-?\d+(?:\.\d+)?[\s,]+-?\d+(?:\.\d+)?\s*\]?$/.test(coords)) fail(400,'Enter three numeric coordinates.');
  // On completion the completer IS the proofreader: replace a name left by an
  // earlier claim (Amy's claim stayed on a row Celia completed, 2026-09-28),
  // but only while the row is not already marked complete.
  const fields = input.action === 'coordinates' ? [] : [[['proofreader','claimedby','completedby'],name,input.action === 'complete' ? {replaceUntilStatus:true} : undefined]];
  const isDate = {userEntered:/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(now))};
  // "Date Started" is the day the cell was claimed (MEC sheet, Ames 2026-09-28).
  if (input.action === 'claim') fields.push([['datestarted','dateclaimed'],now,isDate]);
  // WIP on claim, on a sheet set up for it, and only into an empty Status:
  // whatever is already there (Need Help, a finished status) stays.
  if (input.action === 'claim' && SOURCES[input.dataset].claimedStatus) fields.push([['status'],SOURCES[input.dataset].claimedStatus]);
  if (input.action === 'complete') {
    // A plain M/D/YYYY date is entered like a person typing it, so the sheet
    // stores a real date (9/28/2026), not an ISO timestamp as text.
    // "Date Complete" (retina) or "Date Ended" (MEC).
    // The status the proofreader chose (Nseraf 2026-09-30: most retina cells
    // are "Complete (cut off)", and the form could only write "Complete").
    // It must be one of this sheet's own options, character for character.
    const allowed = SOURCES[input.dataset].completeStatuses || ['Complete'];
    // Plain text only: String(['Complete']) is 'Complete', and a list must not pass as one.
    const status = input.status == null || input.status === '' ? 'Complete' : input.status;
    if (typeof status !== 'string' || !allowed.includes(status)) fail(400,'That status is not one of this sheet\'s options.');
    // whenReopened: on a row the player reopened (Status WIP, their own
    // name), the date, final ID and link from the first completion are
    // replaced by this one's. On any other row a filled cell is kept.
    const mineKeys = [...new Set([me.sheet_name, me.display_name, me.username].map(nameKey).filter(Boolean))];
    const again = {whenReopened:mineKeys};
    // An MEC cell finished as Axon complete and later completed as the whole
    // cell: Complete replaces Axon complete (Ames 2026-11-14, the upgrade).
    const replaceable = status === 'Complete' && allowed.includes('Axon complete') ? [...UNFINISHED_STATUSES,'Axon complete'] : UNFINISHED_STATUSES;
    fields.push([['status'],status,{replaceValues:replaceable}],[['datecomplete','completedtime','dateended'],now,{...isDate,...again}]);
    if (task.final_segment_id && /^\d{1,20}$/.test(task.final_segment_id)) fields.push([['finalseg'],task.final_segment_id,again]);
    // The proofreader's view of the finished cell (Amy 2026-09-28): the
    // retina sheet's "Final Link" column. https only, no spaces or quotes;
    // written RAW like every field, so it can never become a formula.
    const link = String(input.link ?? '').trim();
    if (link) {
      if (link.length > 2000 || !/^https:\/\/[^\s"'<>]+$/i.test(link)) fail(400,'The link must be a single https link.');
      fields.push([['finallink','finalnglink'],link,again]);
    }
    // The type the player gave on the Complete form, where they corrected the
    // AI's type (or chose one with no AI type): the retina sheet's "CitSci
    // Suggested Type" column, beside "AI-predicted BC type" (Celia
    // 2026-10-21). Plain words, written RAW. A sheet without it skips it.
    const cellType = String(input.cellType ?? '').replace(/\s+/g,' ').trim();
    if (cellType) {
      if (cellType.length > 120) fail(400,'Keep the cell type under 120 characters.');
      fields.push([['citscisuggestedtype','suggestedtype'],cellType,again]);
    }
    // Optional note from the Complete form, for the sheet's Notes column.
    const notes = String(input.notes ?? '').replace(/\s+/g,' ').trim();
    if (notes) {
      if (notes.length > 1000) fail(400,'Keep the note under 1000 characters.');
      fields.push([['notes'],notes]);
    }
  }
  // Completion writes exactly Proofreader, Status, Date Complete, Final SegID,
  // Final Link and Notes (Amy 2026-09-28). Coordinates go only to a
  // "Corrected soma" column, never the original "Soma or stem Coords".
  if (input.action === 'coordinates' && coords) fields.push([['correctedsoma'],coords]);
  return fields;
}
/** "129296, 128864, 6565" or "[129296 128864 6565]" -> "129296,128864,6565". */
const pointKey = v => {
  const n = String(v ?? '').match(/-?\d+(?:\.\d+)?/g);
  return n && n.length === 3 ? n.map(x => String(Math.round(Number(x)))).join(',') : '';
};
/**
 * `match` is the segment ID (string), or {segmentId, point} where `point`
 * ([x,y,z], the task's claim point) finds the row on a sheet whose source
 * has matchBy 'startcoords'.
 */
function planSheetUpdate(grid, title, match, fields) {
  const firstColumn = (header,patterns) => {for (const p of patterns) {const n=header.findIndex(h=>h.includes(p)); if(n>=0)return n;} return -1;};
  const byPoint = typeof match === 'object' && match !== null && Array.isArray(match.point);
  const segmentId = typeof match === 'string' ? match : String(match?.segmentId ?? '');
  const want = byPoint ? pointKey(match.point.join(',')) : segmentId;
  if (byPoint && !want) fail(409,'This cell has no starting point to find it in the sheet.');
  let header, headerRow=-1, keyCol=-1;
  for(let i=0;i<Math.min(grid.length,10);i++) {
    const h=grid[i].map(norm), col=firstColumn(h,byPoint ? START_COORD_HEADERS : SEGMENT_HEADERS);
    if(col>=0) {header=h;headerRow=i;keyCol=col;break;}
  }
  if(keyCol<0) fail(409,byPoint ? 'The sheet needs a Starting XYZ Coords column.' : 'The sheet needs a Segment ID column.');
  const matches=[];
  for(let i=headerRow+1;i<grid.length;i++) {
    const cell=grid[i][keyCol];
    if(byPoint ? pointKey(cell)===want : String(cell??'').trim()===segmentId) matches.push(i);
  }
  const what = byPoint ? 'This cell' : 'This segment';
  if(matches.length!==1) fail(409,matches.length ? `${what} appears more than once in the source sheet.` : `${what} is missing from the source sheet.`);
  const row=matches[0], data=[], userEnteredData=[];
  const statusCol=firstColumn(header,['status']);
  // "Empty" for the Proofreader rule includes an in-progress Status: the cell is not finished yet.
  const statusNow=statusCol<0 ? '' : String(grid[row][statusCol]??'').trim();
  const statusEmpty=!statusNow || UNFINISHED_STATUSES.includes(statusNow);
  // A release may clear a claim that is still open: no Status yet, or WIP.
  // "Need Help" and every finished Status keep the name they have.
  const openClaim=!statusNow || OPEN_CLAIM_STATUSES.includes(statusNow);
  let nameCleared=false;
  // Whose row this is, for the rules that only apply to the player's own.
  const nameCol=firstColumn(header,['proofreader','claimedby','completedby']);
  const rowName=nameCol<0 ? '' : nameKey(grid[row][nameCol]);
  const rangeOf=col=>{let letters='',n=col; do {letters=String.fromCharCode(65+n%26)+letters; n=Math.floor(n/26)-1;} while(n>=0); return `'${title.replace(/'/g,"''")}'!${letters}${row+1}`;};
  for(const [patterns,value,opts] of fields) {
    const col=firstColumn(header,patterns);
    if(col<0) continue;
    const existing=String(grid[row][col]??'').trim();
    if(opts?.clearIfName) {
      // Only the releasing player's own name, never someone else's.
      if(existing && openClaim && opts.clearIfName.includes(nameKey(existing))) { data.push({range:rangeOf(col),values:[['']]}); nameCleared=true; }
      continue;
    }
    if(opts?.clearWithName) {
      // onlyValues: clear it only when it holds one of these.
      if(existing && nameCleared && (!opts.onlyValues || opts.onlyValues.includes(existing))) data.push({range:rangeOf(col),values:[['']]});
      continue;
    }
    // Preserve the sheet owner's existing data. Retrying a write is harmless.
    // Exception: the Proofreader on completion, while Status is still empty.
    // Exception: a Status that only says the cell was in progress.
    if(opts?.requireName && !opts.requireName.includes(rowName)) continue;
    // onlyReplace: change a value that is there, never fill an empty cell.
    if(opts?.onlyReplace && !existing) continue;
    const replaceable = (opts?.replaceUntilStatus && statusEmpty && existing!==String(value))
      || (opts?.replaceValues?.includes(existing) && existing!==String(value))
      || (opts?.whenReopened && statusNow==='WIP' && opts.whenReopened.includes(rowName) && existing!==String(value));
    if(existing && !replaceable) continue;
    let letters='',n=col;
    do {letters=String.fromCharCode(65+n%26)+letters; n=Math.floor(n/26)-1;} while(n>=0);
    (opts?.userEntered ? userEnteredData : data).push({range:`'${title.replace(/'/g,"''")}'!${letters}${row+1}`,values:[[String(value)]]});
  }
  // userEnteredData holds only validated M/D/YYYY dates; everything else is RAW.
  return {valueInputOption:'RAW',data,userEnteredData};
}
// ── Annotation Quests ────────────────────────────────────────────────────
function questFor(input) {
  if (!Object.hasOwn(QUESTS,String(input.quest))) fail(400,'There is no such quest.');
  if (!QUEST_ACTIONS.includes(input.action)) fail(400,'Invalid quest action.');
  if (input.action !== 'quest_list' && !/^\d{1,20}$/.test(String(input.segmentId))) fail(400,'Invalid segment ID.');
  if (input.action !== 'quest_list' && QUESTS[input.quest].keyBy === 'index' &&
      !(typeof input.index === 'string' && input.index.trim() && input.index.length <= 40 && pointKey(input.soma))) fail(400,'The cell needs its index and soma coordinates.');
  return QUESTS[input.quest];
}
/** The header row and a column index for each known column, or -1. */
function questHeader(grid, quest) {
  if (quest?.columns) {
    // Whole header names: one column's name is the start of another's.
    const whole=(h,names)=>{for(const n of names){const i=h.indexOf(n); if(i>=0)return i;} return -1;};
    for(let i=0;i<Math.min(grid.length,10);i++) {
      const h=(grid[i]||[]).map(norm);
      if(whole(h,quest.columns.segment)<0) continue;
      return {headerRow:i,cols:Object.fromEntries(Object.entries(quest.columns).map(([key,names])=>[key,whole(h,names)]))};
    }
    fail(409,'The quest sheet needs a Segment ID column.');
  }
  const firstColumn = (header,patterns) => {for (const p of patterns) {const n=header.findIndex(h=>h.includes(p)); if(n>=0)return n;} return -1;};
  for(let i=0;i<Math.min(grid.length,10);i++) {
    const h=(grid[i]||[]).map(norm), seg=firstColumn(h,SEGMENT_HEADERS);
    if(seg<0) continue;
    const cols={segment:seg};
    for(const [key,patterns] of Object.entries(QUEST_COLUMNS)) cols[key]=firstColumn(h,patterns);
    return {headerRow:i,cols};
  }
  fail(409,'The quest sheet needs a Segment ID column.');
}
/** Every cell on the quest tab, for the list in the game. Only the columns
 *  the game shows; the reviewers' columns never leave the sheet. */
function questRows(grid, quest) {
  const {headerRow,cols}=questHeader(grid,quest);
  const at=(row,key)=>cols[key]>=0 ? String(row[cols[key]]??'').trim() : '';
  const rows=[];
  for(let i=headerRow+1;i<grid.length;i++) {
    const row=grid[i]||[];
    const segmentId=at(row,'segment');
    if(!/^\d{1,20}$/.test(segmentId)) continue;
    rows.push({
      index:at(row,'index'), segmentId, soma:at(row,'soma'), cellClass:at(row,'cellClass'), cellType:at(row,'cellType'),
      startLink:/^https:\/\/[^\s"'<>]+$/i.test(at(row,'startLink')) ? at(row,'startLink') : '',
      status:at(row,'status'), splitMerged:at(row,'splitMerged'), link:at(row,'link'),
      annotator:at(row,'name'), date:at(row,'date'), notes:at(row,'notes').slice(0,1000),
      // Only whether a review is waiting on the player; the reviewers' own
      // columns (their notes, names, links) never leave the sheet.
      held:REVIEW_HOLDS.includes(at(row,'reviewStatus')),
      ...(cols.priority>=0 && /^-?\d+(\.\d+)?$/.test(at(row,'priority')) ? {priority:Number(at(row,'priority'))} : {}),
      ...(quest?.predictions ? {latest:/^\d{1,20}$/.test(at(row,'latest'))?at(row,'latest'):'',
        predictions:[at(row,'c1'),at(row,'c2')].map(p=>pointKey(p)?p:''), flag:at(row,'flag').slice(0,60),
        checks:[[at(row,'ok1'),at(row,'is1')],[at(row,'ok2'),at(row,'is2')]].map(([correct,is])=>({correct,is}))} : {}),
    });
  }
  return rows;
}
/** How many open cells the list sends. Claim, Claim next and Play take
 *  from the top, and the list is read again after every claim. */
const QUEST_LIST_OPEN = 50;
/** What the game's list needs from the whole tab (Ames 2026-11-20: "do we
 *  really need to be reading thousands of rows?"): the first open cells, every
 *  row of this player's (held for review too), and counts of the rest. Other
 *  players' rows, names and notes stay on the server. The whole tab is still
 *  read and kept here, for the leaderboard's copy and the claim limit. */
function questListFor(rows, me, openLimit = QUEST_LIST_OPEN) {
  const mine=new Set([me.sheet_name,me.display_name,me.username].map(nameKey).filter(Boolean));
  const out=[], open=[], counts={open:0,taken:0,done:0,total:rows.length};
  for(const r of rows) {
    if(r.annotator && mine.has(nameKey(r.annotator))) { const {priority,...own}=r; out.push(own); continue; }
    if(!r.annotator && !r.status) { counts.open++; open.push(r); }
    else if(r.status) counts.done++;
    else counts.taken++;
  }
  // Open cells go out in the sheet's Priority order, the lowest number first;
  // cells with no number follow, in the sheet's own order (the sort is stable).
  const rank=r=>Number.isFinite(r.priority) ? r.priority : Infinity;
  open.sort((a,b)=>rank(a)===rank(b) ? 0 : rank(a)-rank(b));
  for(const r of open.slice(0,openLimit)) {
      out.push({index:r.index,segmentId:r.segmentId,soma:r.soma,cellClass:r.cellClass,cellType:r.cellType,startLink:r.startLink,
        ...(r.predictions ? {latest:r.latest,predictions:r.predictions,flag:r.flag} : {})});
  }
  return {rows:out,counts};
}
/** Whether this submit is one of the player's first NEW_PLAYER_QUESTS:
 *  fewer than that many other rows already carry their name and a status. */
function isNewPlayerSubmit(rows, me, segmentId) {
  const mine=[...new Set([me.sheet_name,me.display_name,me.username].map(nameKey).filter(Boolean))];
  if(!mine.length) return false;
  const before=rows.filter(r=>r.segmentId!==String(segmentId) && r.status && mine.includes(nameKey(r.annotator))).length;
  return before<NEW_PLAYER_QUESTS;
}
/** A claim is refused once the player holds the quest's limit of cells that
 *  are claimed and not completed. `rows` is the whole tab (questRows). */
function questClaimRoom(rows, me, quest) {
  const limit=Number(quest.claimLimit)||0;
  if(!limit) return;
  const mine=[...new Set([me.sheet_name,me.display_name,me.username].map(nameKey).filter(Boolean))];
  const held=rows.filter(r=>r.annotator && !r.status && mine.includes(nameKey(r.annotator))).length;
  if(held>=limit) fail(409,`You hold ${limit} quests already. Submit or release one first.`);
}
/**
 * The writes for one quest action on one row. Like planSheetUpdate: exact
 * row match on the segment ID, titles quoted, every value RAW except a
 * validated M/D/YYYY date. Whose row it is decides what may change:
 *   claim    an empty Annotator Name takes the player's name; a row that is
 *            someone else's, or already has a status, is refused;
 *   release  the player's own name is cleared, only while nothing is submitted;
 *   submit   on the player's own row (or an unclaimed one, which becomes
 *            theirs) the status, split or merged, share link, date and notes
 *            are written, and written again on a resubmit.
 */
function planQuestUpdate(grid, title, quest, input, me, today, opts = {}) {
  const {headerRow,cols}=questHeader(grid,quest);
  const segmentId=String(input.segmentId);
  const matches=[];
  // Cilia Quest 2: Index and Soma Coords together say which row it is.
  const isRow=quest.keyBy==='index'
    ? line=>cols.index>=0 && cols.soma>=0 && String(line[cols.index]??'').trim()===String(input.index).trim() && pointKey(line[cols.soma])===pointKey(input.soma)
    : line=>String(line[cols.segment]??'').trim()===segmentId;
  for(let i=headerRow+1;i<grid.length;i++) if(isRow(grid[i]||[])) matches.push(i);
  if(matches.length!==1) fail(409,matches.length ? 'This cell appears more than once in the quest sheet.' : 'This cell is not in the quest sheet.');
  const row=matches[0], line=grid[row]||[];
  const existing=key=>cols[key]>=0 ? String(line[cols[key]]??'').trim() : '';
  const mine=[...new Set([me.sheet_name,me.display_name,me.username].map(nameKey).filter(Boolean))];
  const rowName=nameKey(existing('name'));
  const isMine=!!rowName && mine.includes(rowName);
  const name=String(me.sheet_name||me.display_name||me.username||'Player').slice(0,120);
  const rangeOf=col=>{let letters='',n=col; do {letters=String.fromCharCode(65+n%26)+letters; n=Math.floor(n/26)-1;} while(n>=0); return `'${title.replace(/'/g,"''")}'!${letters}${row+1}`;};
  const data=[], userEnteredData=[];
  const put=(key,value,userEntered)=>{ if(cols[key]<0) fail(409,'The quest sheet is missing a column the game writes.'); (userEntered?userEnteredData:data).push({range:rangeOf(cols[key]),values:[[String(value)]]}); };
  if(input.action==='quest_claim') {
    if(rowName && !isMine) fail(409,'Someone else has this cell.');
    if(existing('status')) fail(409,'This cell is already done.');
    if(!rowName) put('name',name);
  } else if(input.action==='quest_release') {
    if(!isMine) fail(409,'This cell is not yours to let go.');
    if(existing('status')) fail(409,'A submitted cell keeps its annotator.');
    put('name','');
  } else if(input.action==='quest_submit') {
    if(rowName && !isMine) fail(409,'Someone else has this cell.');
    const status=input.status;
    if(typeof status!=='string' || !quest.statuses.includes(status)) fail(400,'Choose one of the sheet\'s cilium statuses.');
    const sm=input.splitMerged==null ? '' : input.splitMerged;
    if(typeof sm!=='string' || (sm && !quest.splitMerged.includes(sm))) fail(400,'Split or merged must be one of the sheet\'s options.');
    const link=String(input.link??'').trim();
    if(!link) fail(400,'A share link of your annotations is needed.');
    if(link.length>2000 || !/^https:\/\/[^\s"'<>]+$/i.test(link)) fail(400,'The link must be a single https link.');
    let notes=String(input.notes??'').replace(/\s+/g,' ').trim();
    if(notes.length>1000) fail(400,'Keep the note under 1000 characters.');
    // A tab with no column for the player's own marks (Main, 2026-12-04)
    // keeps them in the note, so they are never dropped.
    if(quest.predictions) for(const [key,label] of [['basal','Basal body'],['daughter','Daughter centriole']]) {
      const v=String(input[key]??'').trim();
      if(cols[key]<0 && MARKS.test(v)) notes=(notes ? notes+' ' : '')+label+' marked at '+v+'.';
    }
    if(!rowName) put('name',name);
    put('status',status);
    if(sm || existing('splitMerged')) put('splitMerged',sm);
    put('link',link);
    if(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(today))) put('date',today,true); else put('date',String(today));
    if(notes || existing('notes')) put('notes',notes);
    if(quest.predictions) putChecks(quest,input,existing,put,key=>cols[key]>=0);
    // One of the player's first quests (opts.newPlayer, counted by the
    // caller from the whole tab): flagged for the reviewers, only into an
    // empty Review status, so a review already under way is never touched.
    // As typed (USER_ENTERED, quest-review.js): a RAW write turned the
    // reviewers' colored dropdown chips into plain text (report 747).
    if(opts.newPlayer && cols.reviewStatus>=0 && !existing('reviewStatus')) put('reviewStatus',NEW_PLAYER_STATUS,true);
  }
  return {valueInputOption:'RAW',data,userEnteredData};
}
/** Cilia Quest 2: what the player says of each prediction. One the model made
 *  is answered Yes, No or unsure (Unspecified Centriole); a Yes says which centriole it is, an unsure says Unspecified Centriole, and
 *  two Yeses cannot be the same one. One the model did not make stays empty.
 *  The coordinates are the player's own marks, where they are not a confirmed
 *  prediction (Ames 2026-12-01: "new coords"). */
const UNSPECIFIED_CENTRIOLE='Unspecified Centriole';
const MARKS=/^\d{1,7}, \d{1,7}, \d{1,7}(?:; \d{1,7}, \d{1,7}, \d{1,7}){0,3}$/;
function putChecks(quest, input, existing, put, has=()=>true) {
  const checks=Array.isArray(input.checks) ? input.checks : [], roles=[];
  for(const n of [1,2]) {
    const made=!!pointKey(existing('c'+n)), c=checks[n-1]||{};
    // "unsure" is shown to players as Unspecified Centriole: a centriole, not clear
    // which, and its Centriole N is... column says so (Celia D, report 769).
    const correct=made ? c.correct : '', is=made && correct==='Yes' ? c.is : made && correct==='unsure' ? UNSPECIFIED_CENTRIOLE : '';
    if(made && !(typeof correct==='string' && quest.predictions.correct.includes(correct))) fail(400,`Say if centriole ${n} is right: Yes, No or Unsure.`);
    if(correct==='Yes' && !(typeof is==='string' && quest.predictions.role.includes(is))) fail(400,`Say which one centriole ${n} is.`);
    if(is && is!=='unsure' && is!==UNSPECIFIED_CENTRIOLE) roles.push(is);
    if(correct || existing('ok'+n)) put('ok'+n,correct);
    if(is || existing('is'+n)) put('is'+n,is);
  }
  if(roles.length===2 && roles[0]===roles[1]) fail(400,'Both centrioles cannot be the same one.');
  for(const key of ['basal','daughter']) {
    const v=String(input[key]??'').trim();
    if(v && !MARKS.test(v)) fail(400,'The marked coordinates could not be read.');
    if(has(key) && (v || existing(key))) put(key,v);
  }
}
/** The rows the leaderboard's copy needs (supabase-quest-sheet-mirror.sql):
 *  only cells with a player's name on them, which are the only ones that can
 *  ever count. The open cells nobody has taken stay on the sheet; they were
 *  most of the tab, over 5000 rows once it was read whole (Ames 2026-11-27:
 *  "why read all the old rows?"). A quest held for review (REVIEW_HOLDS) goes
 *  with no status, so it is not counted until the player sends their update. */
function questMirrorRows(rows) {
  return (Array.isArray(rows)?rows:[]).filter(r=>r&&String(r.annotator||'').trim())
    .map(r=>({segment_id:r.segmentId,annotator:r.annotator,status:r.held?'':r.status,date:r.date}));
}
module.exports={SOURCES,SEGMENT_HEADERS,START_COORD_HEADERS,sourceFor,sheetValues,sheetSpelling,nameKey,planSheetUpdate,pointKey,
  QUESTS,QUEST_COLUMNS,questFor,questHeader,questRows,questListFor,questMirrorRows,QUEST_LIST_OPEN,planQuestUpdate,questClaimRoom,
  REVIEW_HOLDS,NEW_PLAYER_STATUS,NEW_PLAYER_QUESTS,isNewPlayerSubmit};
