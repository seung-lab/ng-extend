'use strict';
const {sourceFor,sheetValues,planSheetUpdate,pointKey,SEGMENT_HEADERS,START_COORD_HEADERS}=require('./sheet-policy');
const SHEETS_IDENTITY='eyewire-ii-spreadsheet@eyewire-ii.iam.gserviceaccount.com';
let cached;
async function sheetsToken(credential) {
  if(cached && cached.expires > Date.now()+60000) return cached.token;
  const adc=await credential.getAccessToken();
  const r=await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SHEETS_IDENTITY}:generateAccessToken`, {
    method:'POST',headers:{Authorization:`Bearer ${adc.access_token}`,'Content-Type':'application/json'},
    body:JSON.stringify({scope:['https://www.googleapis.com/auth/spreadsheets'],lifetime:'600s'}),
    redirect:'error',signal:AbortSignal.timeout(15000),
  });
  if(!r.ok) throw new Error(`Sheet identity unavailable (${r.status})`);
  const data=await r.json(); cached={token:data.accessToken,expires:Date.parse(data.expireTime)}; return cached.token;
}
async function sheetsApi(credential,path,init={}) {
  const token=await sheetsToken(credential);
  const r=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+path,{
    ...init,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.timeout(20000),
  });
  if(!r.ok) { const error=await r.json().catch(()=>({})); throw new Error(`Sheet request failed (${r.status}): ${String(error.error?.message||'').slice(0,300)}`); }
  return r.json();
}
const colLetters=n=>{let s='';do{s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)-1;}while(n>=0);return s;};
const normHeader=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
/**
 * Read only what a write needs (Amy 2026-09-30: "read only the SegID column").
 * It used to read the whole tab (A1:AZ20000, ~14,000 retina rows) on every
 * claim and completion. Now: the first 10 rows (to find the header), the one
 * key column (Start SegID, or Starting XYZ on MEC), then the single matching
 * row. The result is laid out like the full grid, so planSheetUpdate's
 * matching and never-overwrite rules are unchanged.
 */
async function readRowsForMatch(api,sourceId,title,byPoint,want) {
  const q="'"+title.replace(/'/g,"''")+"'";
  const get=range=>api(sourceId+'/values/'+encodeURIComponent(q+'!'+range)+'?valueRenderOption=FORMATTED_VALUE').then(r=>r.values||[]);
  const head=await get('A1:AZ10');
  const patterns=byPoint?START_COORD_HEADERS:SEGMENT_HEADERS;
  let headerRow=-1,keyCol=-1;
  for(let i=0;i<head.length&&keyCol<0;i++){
    const h=(head[i]||[]).map(normHeader);
    for(const p of patterns){const n=h.findIndex(x=>x.includes(p));if(n>=0){headerRow=i;keyCol=n;break;}}
  }
  if(keyCol<0) return head;  // planSheetUpdate reports the missing column
  const L=colLetters(keyCol),first=headerRow+2;
  const column=await get(`${L}${first}:${L}`);
  const grid=head.map(r=>r||[]);
  for(let k=0;k<column.length;k++){
    const i=headerRow+1+k;
    if(!grid[i]) grid[i]=[];
    grid[i][keyCol]=column[k]?.[0]??'';
  }
  for(let i=0;i<grid.length;i++) if(!grid[i]) grid[i]=[];
  const hits=[];
  for(let i=headerRow+1;i<grid.length;i++){
    const cell=grid[i][keyCol];
    if(byPoint?pointKey(cell)===want:String(cell??'').trim()===want) hits.push(i);
  }
  if(hits.length===1&&hits[0]>=head.length){
    const full=await get(`A${hits[0]+1}:AZ${hits[0]+1}`);
    grid[hits[0]]=full[0]||[];
  }
  return grid;
}
async function syncSheet(input,me,task,credential,api=(path,init)=>sheetsApi(credential,path,init)) {
  // The retina sheet's dates read M/D/YYYY (9/28/2026); the lab is on US Eastern time.
  const today=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric'}).format(new Date());
  const source=sourceFor(input),fields=sheetValues(input,me,task,today);
  const meta=await api(source.id+'?fields=sheets.properties');
  const sheet=meta.sheets.find(s=>s.properties.sheetId===source.gid);
  if(!sheet) throw new Error('Registered sheet tab missing');
  const title=sheet.properties.title;
  // MEC's sheet has no segment IDs: its rows are found by the task's claim point.
  const byPoint=source.matchBy==='startcoords';
  const match=byPoint
    ? {segmentId:input.segmentId,point:[task?.claim_point_x,task?.claim_point_y,task?.claim_point_z]}
    : input.segmentId;
  const want=byPoint?pointKey(match.point.join(',')):String(input.segmentId);
  const grid=await readRowsForMatch(api,source.id,title,byPoint,want);
  const plan=planSheetUpdate(grid,title,match,fields);
  if(plan.data.length) await api(source.id+'/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'RAW',data:plan.data})});
  if(plan.userEnteredData.length) await api(source.id+'/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'USER_ENTERED',data:plan.userEnteredData})});
  return {ok:true,updated:plan.data.length+plan.userEnteredData.length};
}
// ── Annotation Quests (Ames 2026-10-12) ──────────────────────────────────
const {QUESTS,questRows,questHeader,planQuestUpdate,questClaimRoom,isNewPlayerSubmit}=require('./sheet-policy');
/** The quest tab's title, from the sheet (the tab is found by its gid, so a
 *  rename does not break it). */
async function questTab(api,quest,gid=quest.gid) {
  const meta=await api(quest.id+'?fields=sheets.properties');
  const sheet=meta.sheets.find(s=>s.properties.sheetId===gid);
  if(!sheet) throw new Error('Quest sheet tab missing');
  return sheet.properties.title;
}
const listCache=new Map(), tabCache=new Map(), gridCache=new Map(), gridReads=new Map(), layoutCache=new Map();
let writeSeq=0;
/** A quest's tabs: its own, then any earlier ones that still hold cells. */
const questGids=quest=>[quest.gid,...(quest.earlier||[])];
const quoted=title=>"'"+title.replace(/'/g,"''")+"'";
/** One quest tab as a grid. A `sparse` quest's tab is mostly rows with nothing
 *  to do yet (Main: 50,000 cells, a few hundred with predictions), so it is
 *  read like readRowsForMatch: the header, the one "SegID used" column, then
 *  only the rows that have one. Every other row is left empty, in place, so
 *  row numbers are the sheet's own. Where the header sits is remembered
 *  (`key`), so the next read asks for the header and the column together. */
async function questGrid(api,quest,title,key) {
  const q=quoted(title);
  const get=range=>api(quest.id+'/values/'+encodeURIComponent(q+'!'+range)+'?valueRenderOption=FORMATTED_VALUE').then(r=>r.values||[]);
  const getAll=async ranges=>{ const got=await api(quest.id+'/values:batchGet?valueRenderOption=FORMATTED_VALUE&'+ranges.map(r=>'ranges='+encodeURIComponent(q+'!'+r)).join('&')); return ranges.map((_,j)=>got.valueRanges?.[j]?.values||[]); };
  if(!quest.sparse) return get(quest.columns?'A1:AZ':'A1:Z');
  const where=head=>{ const found=questHeader(head,quest); return {headerRow:found.headerRow,keyCol:found.cols.segment}; };
  let head,column,at=key && layoutCache.get(key);
  if(at) {
    const L=colLetters(at.keyCol);
    [head,column]=await getAll(['A1:AZ10',`${L}${at.headerRow+2}:${L}`]);
    let now; try { now=where(head); } catch { now=null; }
    if(!now || now.headerRow!==at.headerRow || now.keyCol!==at.keyCol) { at=null; if(key) layoutCache.delete(key); }
  }
  if(!at) {
    head=await get('A1:AZ10');
    try { at=where(head); } catch { return head; }  // the caller reports the missing column
    if(key) layoutCache.set(key,at);
    const L=colLetters(at.keyCol);
    column=await get(`${L}${at.headerRow+2}:${L}`);
  }
  const {headerRow}=at;
  const grid=head.slice(0,headerRow+1).map(r=>r||[]);
  const spans=[];  // [first,last] sheet rows (1-based) that have a segment ID, runs joined
  for(let k=0;k<column.length;k++) {
    grid[headerRow+1+k]=[];
    if(!/^\d{1,20}$/.test(String(column[k]?.[0]??'').trim())) continue;
    const n=headerRow+2+k, last=spans[spans.length-1];
    if(last && last[1]===n-1) last[1]=n; else spans.push([n,n]);
  }
  const parts=[]; for(let i=0;i<spans.length;i+=100) parts.push(spans.slice(i,i+100));
  await Promise.all(parts.map(async part=>{
    const got=await getAll(part.map(([a,b])=>`A${a}:AZ${b}`));
    part.forEach(([a,b],j)=>{ for(let n=a;n<=b;n++) grid[n-1]=got[j][n-a]||[]; });
  }));
  return grid;
}
/** A quest tab's grid, kept for five minutes (Ames 2026-10-13: the list took a
 *  while). The game's own writes are put into the kept grid as they are made
 *  (Ames 2026-12-04: "make it faster"), so a claim or a submit no longer has
 *  the whole tab read again; what the lab changes shows within the five
 *  minutes. Callers that ask during a read share it. */
async function questGridKept(api,questKey,quest,gid) {
  const key=questKey+':'+gid, hit=gridCache.get(key);
  if(hit && hit.expires>Date.now()) return hit;
  if(gridReads.has(key)) return gridReads.get(key);
  const seq=writeSeq;
  const reading=(async()=>{
    const title=await questTabCached(api,questKey,quest,gid);
    const got={title,grid:await questGrid(api,quest,title,key),expires:Date.now()+300000};
    if(seq===writeSeq) gridCache.set(key,got);  // a write made meanwhile is not in this read
    return got;
  })();
  gridReads.set(key,reading);
  try { return await reading; } finally { gridReads.delete(key); }
}
/** Every row of the quest's tabs (questRows). The tabs are read side by side.
 *  The tab's title is kept for an hour: finding it is a round trip. */
async function questList(questKey,credential,api=(path,init)=>sheetsApi(credential,path,init)) {
  const quest=QUESTS[questKey];
  const hit=listCache.get(questKey);
  if(hit && hit.expires>Date.now()) return hit.rows;
  const seq=writeSeq;
  const gids=questGids(quest);
  const kept=await Promise.all(gids.map(gid=>questGridKept(api,questKey,quest,gid)));
  // A cell on two tabs is listed once: the copy with a player's name or a
  // status on it, else the first (the quest's own).
  const rows=[], seen=new Map();
  kept.forEach((tab,t)=>{
    for(const r of questRows(tab.grid,quest)) {
      const key=quest.keyBy==='index' ? r.index+'|'+pointKey(r.soma) : gids[t]+'|'+rows.length, at=seen.get(key);
      if(at===undefined) { seen.set(key,rows.length); rows.push(r); }
      else if(!rows[at].annotator && !rows[at].status && (r.annotator || r.status)) rows[at]=r;
    }
  });
  if(seq===writeSeq) listCache.set(questKey,{rows,expires:Math.min(...kept.map(k=>k.expires))});
  return rows;
}
async function questTabCached(api,questKey,quest,gid=quest.gid) {
  const key=questKey+':'+gid, hit=tabCache.get(key);
  if(hit && hit.expires>Date.now()) return hit.title;
  const title=await questTab(api,quest,gid);
  tabCache.set(key,{title,expires:Date.now()+3600000});
  return title;
}
/** The cell's row in a kept grid of a quest keyed by Index and Soma Coords, or
 *  -1: where to look on the sheet, never what to write. */
function keptRow(grid,quest,input) {
  let found; try { found=questHeader(grid,quest); } catch { return -1; }
  const {headerRow,cols}=found;
  if(cols.index<0 || cols.soma<0) return -1;
  const hits=[];
  for(let i=headerRow+1;i<grid.length;i++) { const line=grid[i]||[]; if(String(line[cols.index]??'').trim()===String(input.index).trim() && pointKey(line[cols.soma])===pointKey(input.soma)) hits.push(i); }
  return hits.length===1 ? hits[0] : -1;
}
/** The writes just made, put into the kept grid, so the next list shows them
 *  without a read. */
function keepWrites(key,title,plan) {
  const kept=gridCache.get(key);
  if(!kept) return;
  const front=quoted(title)+'!';
  for(const w of [...plan.data,...plan.userEnteredData]) {
    const m=w.range.startsWith(front) && /^([A-Z]+)(\d+)$/.exec(w.range.slice(front.length));
    if(!m) { gridCache.delete(key); return; }
    let col=0; for(const ch of m[1]) col=col*26+ch.charCodeAt(0)-64;
    const line=(kept.grid[m[2]-1] ||= []);
    while(line.length<col) line.push('');
    line[col-1]=String(w.values[0][0]);
  }
}
async function syncQuest(input,me,credential,api=(path,init)=>sheetsApi(credential,path,init)) {
  const quest=QUESTS[input.quest];
  const today=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric'}).format(new Date());
  // A claim counts the cells the player already holds, from the whole tab.
  if(input.action==='quest_claim') questClaimRoom(await questList(input.quest,credential,api),me,quest);
  // A submit counts the player's quests so far: their first few are marked
  // "New Player" for the reviewers (Celia 2026-11-06).
  const newPlayer=input.action==='quest_submit' && isNewPlayerSubmit(await questList(input.quest,credential,api),me,input.segmentId);
  // The cell's row is on one of the quest's tabs: its own first, then any
  // earlier one. What is written is always decided from the row as the sheet
  // has it now. A quest keyed by Index and Soma Coords finds the row in the
  // kept grid and reads the header and that one row fresh; if the row is not
  // where the kept grid has it, the tab is read again.
  let plan, missing, wroteTo;
  const NOT_HERE='This cell is not in the quest sheet.';
  for(const gid of questGids(quest)) {
    const title=await questTabCached(api,input.quest,quest,gid), key=input.quest+':'+gid;
    const tryPlan=grid=>{ try { plan=planQuestUpdate(grid,title,quest,input,me,today,{newPlayer}); wroteTo={key,title}; return true; } catch(e) { if(e?.message!==NOT_HERE) throw e; missing=e; return false; } };
    if(quest.keyBy!=='index') { if(tryPlan(await readRowsForMatch(api,quest.id,title,false,String(input.segmentId)))) break; continue; }
    const kept=gridCache.get(key), at=kept && kept.expires>Date.now() ? keptRow(kept.grid,quest,input) : -1;
    if(at>=0) {
      const q=quoted(title), ranges=['A1:AZ10',`A${at+1}:AZ${at+1}`];
      const got=await api(quest.id+'/values:batchGet?valueRenderOption=FORMATTED_VALUE&'+ranges.map(r=>'ranges='+encodeURIComponent(q+'!'+r)).join('&'));
      const head=got.valueRanges?.[0]?.values||[], line=got.valueRanges?.[1]?.values?.[0]||[];
      const fresh=head.slice(); fresh[at]=line;
      if(tryPlan(fresh)) break;
      gridCache.delete(key); listCache.delete(input.quest);  // the sheet has moved under the kept grid
    } else if(kept && kept.expires>Date.now()) { if(tryPlan(kept.grid)) break; continue; }  // not on this tab (or there twice: refused)
    gridCache.delete(key);
    if(tryPlan((await questGridKept(api,input.quest,quest,gid)).grid)) break;
  }
  if(!plan) throw missing;
  writeSeq++;  // a read under way was made before this write
  try {
    if(plan.data.length) await api(quest.id+'/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'RAW',data:plan.data})});
    if(plan.userEnteredData.length) await api(quest.id+'/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'USER_ENTERED',data:plan.userEnteredData})});
  } catch(e) { gridCache.delete(wroteTo.key); listCache.delete(input.quest); throw e; }
  keepWrites(wroteTo.key,wroteTo.title,plan);
  listCache.delete(input.quest);  // the next list is made again from the kept grids
  // newPlayer: for the reviewer's note on a new player's submit (index.js).
  return {ok:true,updated:plan.data.length+plan.userEnteredData.length,...(newPlayer?{newPlayer:true}:{})};
}
/** Tests start from nothing kept. */
function forgetQuestReads() { listCache.clear(); gridCache.clear(); layoutCache.clear(); tabCache.clear(); }
module.exports={syncSheet,sheetsApi,questList,syncQuest,forgetQuestReads};

// ── The Pyr Users sheet (Ames 2026-10-28, Celia D report 284) ──────────────
// Everyone on it was invited; a pilot tester who is not on it came from the
// web (a Beta request). Every tab is read; only its email columns leave here.
const PYR_USERS_SHEET='1NWwQP9OdoVOq8m_LO_DlFeTeOsAueH_Kwwr3GM0aiAI';
const EMAIL_HEADER=/email/i;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** {emails: {address: tab title}} for every address in an email column. */
async function pilotSheetEmails(credential) {
  const api=(path,init)=>sheetsApi(credential,path,init);
  const meta=await api(PYR_USERS_SHEET+'?fields=sheets.properties.title');
  const emails={};
  for(const sheet of meta.sheets||[]) {
    const title=sheet.properties.title;
    const q="'"+title.replace(/'/g,"''")+"'";
    const rows=(await api(PYR_USERS_SHEET+'/values/'+encodeURIComponent(q+'!A1:AK'))).values||[];
    const cols=(rows[0]||[]).map((h,i)=>EMAIL_HEADER.test(String(h))?i:-1).filter(i=>i>=0);
    for(const row of rows.slice(1)) for(const i of cols) {
      const email=String(row[i]||'').trim().toLowerCase();
      if(EMAIL.test(email) && !emails[email]) emails[email]=title;
    }
  }
  return {emails};
}
module.exports.pilotSheetEmails=pilotSheetEmails;
