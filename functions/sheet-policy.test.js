const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sourceFor,sheetValues,sheetSpelling,planSheetUpdate}=require('./sheet-policy');
const input={dataset:'pinky_nf_v2',segmentId:'123',action:'complete'};
const me={id:'mine',display_name:'=IMPORTXML("https://attacker", "x")'};
const task={assigned_to:'mine',dataset:input.dataset,segment_id:'123',status:'completed',final_segment_id:'456',soma_coords:'1, 2, 3'};
test('reject arbitrary destinations, actions and other users',()=>{
 assert.throws(()=>sourceFor({...input,dataset:'https://evil'}));
 assert.throws(()=>sourceFor({...input,action:'write'}));
 assert.throws(()=>sheetValues(input,me,{...task,assigned_to:'someone-else'},'now'));
 assert.throws(()=>sheetValues(input,me,{...task,status:'assigned'},'now'));
});
test('matches exact source IDs, quotes titles, preserves existing values and writes formulas as RAW text',()=>{
 const grid=[['Final SegID','Start SegID','Proofreader','Status','Soma coords'],['','123','','','existing'],['','1234','','','']];
 const plan=planSheetUpdate(grid,"Amy's cells",'123',sheetValues(input,me,task,'now'));
 assert.equal(plan.valueInputOption,'RAW');
 assert.deepEqual(plan.data.map(x=>x.range),["'Amy''s cells'!C2","'Amy''s cells'!D2","'Amy''s cells'!A2"]);
 assert.equal(plan.data[0].values[0][0],me.display_name);
 assert.throws(()=>planSheetUpdate([...grid,grid[1]],'cells','123',[]));
});
test('complete writes the Final Link column, https only, never Start link',()=>{
 const link='https://spelunker.cave-explorer.org/#!middleauth+https://global.daf-apis.com/nglstate/api/v1/123';
 const grid=[['Start SegID','Start link','Status','Final SegID','Final Link'],['123','https://old','','','']];
 const plan=planSheetUpdate(grid,'cells','123',sheetValues({...input,link},me,task,'now'));
 const byCol=Object.fromEntries(plan.data.map(x=>[x.range.split('!')[1][0],x.values[0][0]]));
 assert.equal(byCol.E,link);
 assert.equal(byCol.B,undefined);
 for(const bad of ['http://x.test','javascript:alert(1)','=IMPORTXML("https://a","b")','https://a b']) assert.throws(()=>sheetValues({...input,link:bad},me,task,'now'),/https link/);
 assert.doesNotThrow(()=>sheetValues({...input,link:''},me,task,'now'));
});
test('complete on the 2026-09-28 retina sheet writes exactly Proofreader, Status, Date Complete, Final SegID, Final Link, Notes',()=>{
 const header=['Priority (0=highest)','box_name','Index BC Sheet','Index Master','New Index','Soma or stem Coords','Start SegID','Start link','Proofreader','Status','Date Complete','Final SegID','Final Link','Notes','AI-predicted BC type'];
 const row=['12517','Topleft 500x500','BC16931','','','','123','https://start','','','','','','','t3a'];
 const link='https://spelunker.cave-explorer.org/#!middleauth+https://global.daf-apis.com/nglstate/api/v1/9';
 const plan=planSheetUpdate([header,row],'Focused BCs','123',sheetValues({...input,dataset:'stroeh_mouse_retina',link,notes:'  axon  cut\noff '},me,{...task,dataset:'stroeh_mouse_retina'},'9/28/2026'));
 const byHeader=Object.fromEntries([...plan.data,...plan.userEnteredData].map(x=>{const c=x.range.split('!')[1].replace(/\d+$/,'');return [header[c.charCodeAt(0)-65],x.values[0][0]];}));
 assert.deepEqual(Object.keys(byHeader).sort(),['Date Complete','Final Link','Final SegID','Notes','Proofreader','Status']);
 assert.equal(byHeader.Notes,'axon cut off');
 assert.equal(byHeader['Final SegID'],'456');
});
test('completion replaces a Proofreader left by an earlier claim, but never on a completed row',()=>{
 const header=['Start SegID','Proofreader','Status','Final SegID'];
 const celia={id:'mine',display_name:'Celia D'};
 const t={...task,dataset:'stroeh_mouse_retina'};
 const open=planSheetUpdate([header,['123','Amy R. Sterling','','']],'s','123',sheetValues({...input,dataset:'stroeh_mouse_retina'},celia,t,'now'));
 assert.equal(open.data.find(x=>x.range.endsWith('!B2')).values[0][0],'Celia D');
 const done=planSheetUpdate([header,['123','Amy R. Sterling','Complete','']],'s','123',sheetValues({...input,dataset:'stroeh_mouse_retina'},celia,t,'now'));
 assert.equal(done.data.find(x=>x.range.endsWith('!B2')),undefined);
 const claim=planSheetUpdate([header,['123','Amy R. Sterling','','']],'s','123',sheetValues({...input,dataset:'stroeh_mouse_retina',action:'claim'},celia,{...t,status:'assigned'},'now'));
 assert.equal(claim.data.find(x=>x.range.endsWith('!B2')),undefined);
});
// ── Annotation Quests (the Cilia sheet, read 2026-10-12) ──────────────────
const {QUESTS,questFor,questRows,planQuestUpdate}=require('./sheet-policy');
const QH=['Index','Soma Coords','Latest SegID','Cell Class','Cell Class (machine)','Confidence Cell Class (machine)','Cell Type','Cell Type (machine)','Confidence Cell Type (machine)','Start Link','Cilium status','Cilium split or merged?','Annotation share link','Share link missing annotation?','Annotator Name','Date (MM/DD/YYYY)','Annotator Notes','Review Notes & Feedback','Annotations reviewed by','Updated link'];
const qrow=(over={})=>{const r=['A5','37166, 16688, 1973','720575940561794892','AC','AC','0.99','OFF SAC','','','https://spelunker.cave-explorer.org/#!middleauth+https://global.daf-apis.com/nglstate/api/v1/5309136999809024','','','','','','','','','',''];for(const [k,v] of Object.entries(over)) r[QH.indexOf(k)]=v;return r;};
const quest=QUESTS.retina_cilia, qme={id:'mine',display_name:'Amy Sterling',username:'amy'};
const cols=plan=>Object.fromEntries([...plan.data,...plan.userEnteredData].map(x=>{const c=x.range.split('!')[1].replace(/\d+$/,'');return [[...QH,'Review status','Player Link','Player Notes','Review accepted'][c.charCodeAt(0)-65],x.values[0][0]];}));
test('quests: only registered quests and actions, with a segment ID',()=>{
 assert.throws(()=>questFor({quest:'https://evil',action:'quest_list'}));
 assert.throws(()=>questFor({quest:'retina_cilia',action:'complete',segmentId:'1'}));
 assert.throws(()=>questFor({quest:'retina_cilia',action:'quest_claim',segmentId:'abc'}));
 assert.doesNotThrow(()=>questFor({quest:'retina_cilia',action:'quest_list'}));
});
test('quests: the list carries the shown columns only, by header, and skips rows without an ID',()=>{
 const rows=questRows([['Cilia Test Spreadsheet'],QH,qrow(),qrow({'Latest SegID':'','Index':'A6'}),qrow({'Index':'A7','Latest SegID':'5','Annotator Name':'Nseraf','Cilium status':'No cilium','Review Notes & Feedback':'secret'})]);
 assert.equal(rows.length,2);
 assert.deepEqual(Object.keys(rows[0]).sort(),['annotator','cellClass','cellType','date','held','index','link','notes','segmentId','soma','splitMerged','startLink','status']);
 assert.equal(rows[0].cellType,'OFF SAC');
 assert.equal(rows[0].startLink.startsWith('https://spelunker'),true);
 assert.equal(rows[1].annotator,'Nseraf');
 assert.equal(JSON.stringify(rows).includes('secret'),false);
});
test('quests: a claim writes only Annotator Name, and never over someone else or a finished row',()=>{
 const plan=planQuestUpdate([QH,qrow()],'All Cells',quest,{action:'quest_claim',segmentId:'720575940561794892'},qme,'10/12/2026');
 assert.deepEqual(cols(plan),{'Annotator Name':'Amy Sterling'});
 assert.equal(plan.data[0].range,"'All Cells'!O2");
 assert.throws(()=>planQuestUpdate([QH,qrow({'Annotator Name':'Nseraf'})],'s',quest,{action:'quest_claim',segmentId:'720575940561794892'},qme,'now'),/Someone else/);
 assert.throws(()=>planQuestUpdate([QH,qrow({'Cilium status':'No cilium'})],'s',quest,{action:'quest_claim',segmentId:'720575940561794892'},qme,'now'),/already done/);
 // Claiming again is harmless: the name is there, nothing is written.
 assert.equal(planQuestUpdate([QH,qrow({'Annotator Name':'amy sterling'})],'s',quest,{action:'quest_claim',segmentId:'720575940561794892'},qme,'now').data.length,0);
 assert.throws(()=>planQuestUpdate([QH,qrow()],'s',quest,{action:'quest_claim',segmentId:'1'},qme,'now'),/not in the quest sheet/);
});
test('quests: a player holds at most the quest\'s limit of uncompleted cells',()=>{
 const {questClaimRoom}=require('./sheet-policy');
 const held=(n)=>Array.from({length:n},(_,i)=>({annotator:i%2?'Amy Sterling':'amysterling',status:''}));
 assert.equal(quest.claimLimit,3);
 assert.doesNotThrow(()=>questClaimRoom([...held(2),{annotator:'Amy Sterling',status:'No cilium'},{annotator:'Nseraf',status:''}],qme,quest));
 assert.throws(()=>questClaimRoom(held(3),qme,quest),/hold 3 quests/);
 // Completed cells and other players' cells do not count.
 assert.doesNotThrow(()=>questClaimRoom([{annotator:'Amy Sterling',status:'Need help'},{annotator:'Nseraf',status:''},{annotator:'Nseraf',status:''},{annotator:'Nseraf',status:''}],qme,quest));
 assert.doesNotThrow(()=>questClaimRoom(held(3),qme,{...quest,claimLimit:0}));
});
test('quests: the list sends the first open cells, every row of the player\'s, and counts of the rest',()=>{
 const {questListFor}=require('./sheet-policy');
 const row=(i,o={})=>({index:'A'+i,segmentId:String(i),soma:'1, 2, 3',cellClass:'SAC',cellType:'ON SAC',startLink:'https://x/'+i,status:'',splitMerged:'',link:'',annotator:'',date:'',notes:'',held:false,...o});
 const rows=[
  row(1,{annotator:'Nseraf'}),                                         // taken by another
  row(2,{annotator:'Nseraf',status:'No cilium',notes:'their note'}),   // done by another
  row(3,{annotator:'amy sterling'}),                                   // held by me
  row(4,{annotator:'Amy Sterling',status:'Cilium annotated',held:true,notes:'mine'}), // mine, sent back
  row(5,{annotator:'AMY',status:'Need help'}),                         // mine by username
  ...Array.from({length:60},(_,i)=>row(100+i)),                        // open
 ];
 const out=questListFor(rows,qme);
 assert.deepEqual(out.counts,{open:60,taken:1,done:1,total:65});
 assert.deepEqual(out.rows.filter(r=>r.annotator).map(r=>r.segmentId),['3','4','5']);
 assert.equal(out.rows.find(r=>r.segmentId==='4').held,true);
 const open=out.rows.filter(r=>!r.annotator);
 assert.equal(open.length,50);
 assert.deepEqual(open.slice(0,2).map(r=>r.segmentId),['100','101']);
 assert.deepEqual(Object.keys(open[0]).sort(),['cellClass','cellType','index','segmentId','soma','startLink']);
 // Nothing of other players' leaves: no names, notes or rows.
 assert.ok(!/Nseraf|their note/.test(JSON.stringify(out)));
 assert.equal(questListFor(rows,qme,5).rows.filter(r=>!r.annotator).length,5);
 assert.equal(questListFor(rows,{id:'x'}).rows.length,50);
});
test('quests: a release clears only the player\'s own name, only before a submit',()=>{
 const own=planQuestUpdate([QH,qrow({'Annotator Name':'Amy Sterling'})],'s',quest,{action:'quest_release',segmentId:'720575940561794892'},qme,'now');
 assert.deepEqual(cols(own),{'Annotator Name':''});
 assert.throws(()=>planQuestUpdate([QH,qrow({'Annotator Name':'Nseraf'})],'s',quest,{action:'quest_release',segmentId:'720575940561794892'},qme,'now'),/not yours/);
 assert.throws(()=>planQuestUpdate([QH,qrow({'Annotator Name':'Amy Sterling','Cilium status':'No cilium'})],'s',quest,{action:'quest_release',segmentId:'720575940561794892'},qme,'now'),/keeps its annotator/);
});
test('quests: a submit writes K, L, M, P, Q (and O when empty) from the sheet\'s own options, dates as real dates',()=>{
 const link='https://eyewire-ii-community-dot-brain-wire-dot-seung-lab.ue.r.appspot.com/#!middleauth+https://global.brain-wire-test.org/nglstate/api/v1/1';
 const input={action:'quest_submit',segmentId:'720575940561794892',status:'Cilium annotated',splitMerged:'Split',link,notes:' two  cilia\nfound '};
 const plan=planQuestUpdate([QH,qrow()],'All Cells',quest,input,qme,'10/12/2026');
 assert.deepEqual(cols(plan),{'Annotator Name':'Amy Sterling','Cilium status':'Cilium annotated','Cilium split or merged?':'Split','Annotation share link':link,'Date (MM/DD/YYYY)':'10/12/2026','Annotator Notes':'two cilia found'});
 assert.deepEqual(plan.userEnteredData.map(x=>x.values[0][0]),['10/12/2026']);
 assert.equal(plan.valueInputOption,'RAW');
 // A resubmit on the player's own row replaces the earlier answer.
 const again=planQuestUpdate([QH,qrow({'Annotator Name':'amysterling','Cilium status':'Need help','Annotation share link':'https://old'})],'s',quest,{...input,status:'No cilium',splitMerged:''},qme,'10/13/2026');
 assert.equal(cols(again)['Cilium status'],'No cilium');
 assert.equal(cols(again)['Annotation share link'],link);
 assert.equal(cols(again)['Annotator Name'],undefined);
 for(const bad of [{status:'Done'},{status:''},{splitMerged:'Both'},{link:'http://x'},{link:''},{link:'=IMPORTXML("https://a","b")'},{notes:'x'.repeat(1001)}]) assert.throws(()=>planQuestUpdate([QH,qrow()],'s',quest,{...input,...bad},qme,'now'));
 assert.throws(()=>planQuestUpdate([QH,qrow({'Annotator Name':'Nseraf'})],'s',quest,input,qme,'now'),/Someone else/);
 const odd=planQuestUpdate([QH,qrow()],'s',quest,input,qme,'=NOW()');
 assert.equal(odd.userEnteredData.length,0);
});
test('the completion date is entered as a real date only when it is a plain M/D/YYYY value',()=>{
 const header=['Start SegID','Status','Date Complete'];
 const ok=planSheetUpdate([header,['123','','']],'s','123',sheetValues(input,me,task,'9/28/2026'));
 assert.deepEqual(ok.userEnteredData.map(x=>x.values[0][0]),['9/28/2026']);
 assert.equal(ok.data.some(x=>x.values[0][0]==='9/28/2026'),false);
 const odd=planSheetUpdate([header,['123','','']],'s','123',sheetValues(input,me,task,'=NOW()'));
 assert.equal(odd.userEnteredData.length,0);
 assert.equal(odd.valueInputOption,'RAW');
});
test('MEC rows are found by Starting XYZ Coords; claim fills Date Started, complete fills Date Ended and Final NG Link',()=>{
 const header=['Index','Starting XYZ Coords','Cell Type (EWH)','Cell Type (NN)','AIS Coords','Status','Proofreader','Date Started','Date Ended','AIS annotated?','Final NG Link','Notes/Temp Links'];
 const grid=[['','Princeton Server START LINK: https://x'],header,
   ['1280','129296, 128864, 6565','Pyramidal','excitatory','128388, 128062, 6576','','','','','','',''],
   ['1281','156624, 133344, 4436','Pyramidal','excitatory','','','','','','','','']];
 const mec={dataset:'pni_mec',segmentId:'720575947373272744'};
 const t={assigned_to:'mine',dataset:'pni_mec',segment_id:mec.segmentId,claim_point_x:129296,claim_point_y:128864,claim_point_z:6565};
 const claim=planSheetUpdate(grid,'Cells',{segmentId:mec.segmentId,point:[129296,128864,6565]},sheetValues({...mec,action:'claim'},{id:'mine',username:'celiad'},{...t,status:'assigned'},'9/28/2026'));
 assert.deepEqual(claim.data.map(d=>[d.range,d.values[0][0]]),[["'Cells'!G3",'celiad']]);
 assert.deepEqual(claim.userEnteredData.map(d=>[d.range,d.values[0][0]]),[["'Cells'!H3",'9/28/2026']]);
 const link='https://eyewire-ii-community-dot-brain-wire-dot-seung-lab.ue.r.appspot.com/#!middleauth+https://global.brain-wire-test.org/nglstate/api/v1/1';
 const done=planSheetUpdate(grid,'Cells',{segmentId:mec.segmentId,point:[129296,128864,6565]},sheetValues({...mec,action:'complete',link},{id:'mine',username:'celiad'},{...t,status:'completed'},'9/29/2026'));
 const all=[...done.data,...done.userEnteredData].map(d=>[d.range,d.values[0][0]]).sort();
 assert.deepEqual(all,[["'Cells'!F3",'Complete'],["'Cells'!G3",'celiad'],["'Cells'!I3",'9/29/2026'],["'Cells'!K3",link]]);
 // A point that is not in the sheet, or appears twice, is refused.
 assert.throws(()=>planSheetUpdate(grid,'Cells',{segmentId:'1',point:[1,2,3]},[]),/missing/);
 assert.throws(()=>planSheetUpdate([...grid,grid[2]],'Cells',{segmentId:'1',point:[129296,128864,6565]},[]),/more than once/);
 assert.throws(()=>planSheetUpdate(grid,'Cells',{segmentId:'1',point:[null,null,null]},[]),/starting point/);
 // Retina's segment matching is unchanged.
 assert.equal(sourceFor({...mec,action:'claim'}).matchBy,'startcoords');
});
test('complete writes the chosen status, only from the sheet\'s own options',()=>{
 const header=['Start SegID','Proofreader','Status','Date Complete','Final SegID','Final Link','Notes'];
 const retina={...input,dataset:'stroeh_mouse_retina'}, rtask={...task,dataset:'stroeh_mouse_retina'};
 const statusOf=(inp,row=['123','','','','','',''])=>{
  const plan=planSheetUpdate([header,row],'Focused BCs','123',sheetValues(inp,me,rtask,'10/3/2026'));
  return plan.data.find(x=>x.range.endsWith('!C2'))?.values[0][0];
 };
 // Exactly the four endings in the sheet's dropdown, spelled as it spells them.
 for(const ok of ['Complete','Complete (cut off)','Not BC',"Can't Complete"]) assert.equal(statusOf({...retina,status:ok}),ok);
 // No status sent (an older client, the menu's Mark as Proofread): plain Complete, as before.
 assert.equal(statusOf(retina),'Complete');
 assert.equal(statusOf({...retina,status:''}),'Complete');
 // In-progress options, near misses, formulas and junk never reach the sheet.
 for(const bad of ['WIP','Need Help','complete','Complete (cut-off)','Complete (cut off) ','Can\u2019t Complete','=HYPERLINK("https://x","y")','Done',' ',123,{},['Complete']])
  assert.throws(()=>sheetValues({...retina,status:bad},me,rtask,'now'),/not one of this sheet/);
 // A sheet with no list of its own takes plain Complete only.
 assert.equal(sheetValues({...input,status:'Complete'},me,task,'now').find(f=>f[0][0]==='status')[1],'Complete');
 assert.throws(()=>sheetValues({...input,status:'Complete (cut off)'},me,task,'now'),/not one of this sheet/);
 assert.throws(()=>sheetValues({...input,dataset:'pni_mec',status:'Not BC'},me,{...task,dataset:'pni_mec'},'now'),/not one of this sheet/);
});
test('completing replaces an in-progress Status (WIP, Need Help), never a final one',()=>{
 const header=['Start SegID','Proofreader','Status','Date Complete'];
 const retina={...input,dataset:'stroeh_mouse_retina',status:'Complete (cut off)'}, rtask={...task,dataset:'stroeh_mouse_retina'};
 const run=row=>{
  const plan=planSheetUpdate([header,row],'Focused BCs','123',sheetValues(retina,me,rtask,'10/3/2026'));
  return Object.fromEntries([...plan.data,...plan.userEnteredData].map(x=>[x.range.split('!')[1],x.values[0][0]]));
 };
 for(const wip of ['WIP','Need Help']) {
  const out=run(['123','Someone Else',wip,'']);
  assert.equal(out.C2,'Complete (cut off)');
  // The row was not finished, so the completer becomes the Proofreader too.
  assert.equal(out.B2,me.display_name||me.username);
 }
 // A row the lab already gave a final status keeps it, and keeps its Proofreader.
 for(const final of ['Complete','Not BC',"Can't Complete",'Complete (cut off)']) {
  const out=run(['123','Someone Else',final,'9/1/2026']);
  assert.equal(out.C2,undefined);
  assert.equal(out.B2,undefined);
 }
});

test('the sheet keeps the spelling it already has for a player, and never swaps in another name',()=>{
 // Krzysztof: Pyr has the name from his sign in, the sheet has it without the space
 assert.equal(sheetSpelling('Krzysztof Kruk',['KrzysztofKruk','KrzysztofKruk','Nseraf','Krzysztof Kruk']),'KrzysztofKruk');
 // capitals: the sheet's usual spelling wins
 assert.equal(sheetSpelling('annkri',['Annkri','Annkri','annkri']),'Annkri');
 // a tie goes to the player's own spelling
 assert.equal(sheetSpelling('Celia D',['CeliaD','Celia D']),'Celia D');
 // a username or nickname in the sheet is a different name and is not used
 assert.equal(sheetSpelling('Jaime Skelton',['AzureJay','azurejay']),'');
 assert.equal(sheetSpelling('Amy R. Sterling',['amy','Nseraf']),'');
 // nothing to go on
 assert.equal(sheetSpelling('',['x']),'');
 assert.equal(sheetSpelling('New Player',[]),'');
 assert.equal(sheetSpelling('New Player',null),'');

 const input={dataset:'stroeh_mouse_retina',segmentId:'123',action:'claim'};
 const task={assigned_to:'kk',dataset:'stroeh_mouse_retina',segment_id:'123',status:'assigned'};
 const nameOf=me=>sheetValues(input,me,task,'10/8/2026')[0][1];
 assert.equal(nameOf({id:'kk',display_name:'Krzysztof Kruk',sheet_name:'KrzysztofKruk'}),'KrzysztofKruk');
 // no spelling found: the display name, as it always was, even with a username set
 assert.equal(nameOf({id:'kk',username:'celiad',display_name:'Celia D',sheet_name:''}),'Celia D');
 assert.equal(nameOf({id:'kk',username:'celiad',display_name:''}),'celiad');
});
test('releasing a claim takes the player\'s own name off the row, and nothing else',()=>{
 const rel={dataset:'stroeh_mouse_retina',segmentId:'123',action:'release'};
 const annkri={id:'mine',display_name:'annkri',username:'Annkri'};
 const held={assigned_to:'mine',dataset:rel.dataset,segment_id:'123',status:'in_progress'};
 const head=['Start SegID','Proofreader','Status','Date Started','Notes'];
 const plan=(row,who=annkri,t=held)=>planSheetUpdate([head,row],'cells','123',sheetValues(rel,who,t,'now'));
 // Her name, in either spelling, on an open claim: cleared, with the start date.
 assert.deepEqual(plan(['123','Annkri','','10/8/2026','keep me']).data,[{range:"'cells'!B2",values:[['']]},{range:"'cells'!D2",values:[['']]}]);
 assert.deepEqual(plan(['123','annkri','WIP','','']).data,[{range:"'cells'!B2",values:[['']]},{range:"'cells'!C2",values:[['']]}]);
 // Someone else's name stays, and so does its start date.
 assert.deepEqual(plan(['123','Nseraf','','10/8/2026','']).data,[]);
 // A row waiting on a gamemaster or already finished keeps its name.
 assert.deepEqual(plan(['123','Annkri','Need Help','','']).data,[]);
 assert.deepEqual(plan(['123','Annkri','Complete (cut off)','','']).data,[]);
 assert.deepEqual(plan(['123','Annkri',"Can't Complete",'','']).data,[]);
 // Nothing to clear: nothing written.
 assert.deepEqual(plan(['123','','','','']).data,[]);
 // Only the player who holds the claim, and never a completed cell.
 assert.throws(()=>sheetValues(rel,annkri,{...held,assigned_to:'someone-else'},'now'));
 assert.throws(()=>sheetValues(rel,annkri,{...held,status:'completed'},'now'));
 assert.throws(()=>sheetValues(rel,annkri,{...held,status:'pending'},'now'));
 // The name as the sheet spells it (spaces and capitals aside) counts as hers.
 assert.deepEqual(plan(['123','KrzysztofKruk','','',''],{id:'mine',display_name:'Krzysztof Kruk'}).data,[{range:"'cells'!B2",values:[['']]}]);
});
test('reopening a completed cell puts its row back to WIP, and the next completion replaces what the first one wrote',()=>{
 const base={dataset:'stroeh_mouse_retina',segmentId:'123'};
 const kk={id:'mine',display_name:'Krzysztof Kruk',username:'KrzysztofKruk',sheet_name:'KrzysztofKruk'};
 const open={assigned_to:'mine',dataset:base.dataset,segment_id:'123',status:'in_progress',final_segment_id:'456'};
 const head=['Start SegID','Proofreader','Status','Date Complete','Final SegID','Final Link','Notes'];
 const reopen=row=>planSheetUpdate([head,row],'cells','123',sheetValues({...base,action:'reopen'},kk,open,'10/10/2026'));
 // His own finished row: Status becomes WIP and nothing else is touched.
 assert.deepEqual(reopen(['123','KrzysztofKruk','Complete (cut off)','10/9/2026','456','https://old.example/link','note']).data,[{range:"'cells'!C2",values:[['WIP']]}]);
 assert.deepEqual(reopen(['123','KrzysztofKruk','Complete','10/9/2026','456','','']).data,[{range:"'cells'!C2",values:[['WIP']]}]);
 // Someone else's row, or a row that is not finished: left alone.
 assert.deepEqual(reopen(['123','Nseraf','Complete (cut off)','10/9/2026','456','','']).data,[]);
 assert.deepEqual(reopen(['123','KrzysztofKruk','Need Help','','','','']).data,[]);
 assert.deepEqual(reopen(['123','KrzysztofKruk','','','','','']).data,[]);
 // The claim must be open again first.
 assert.throws(()=>sheetValues({...base,action:'reopen'},kk,{...open,status:'completed'},'now'));
 assert.throws(()=>sheetValues({...base,action:'reopen'},kk,{...open,assigned_to:'someone-else'},'now'));
 // Completing it again: the WIP row takes the new status, date, final ID and link.
 const done={...open,status:'completed',final_segment_id:'789'};
 const again=row=>planSheetUpdate([head,row],'cells','123',sheetValues({...base,action:'complete',status:'Complete',link:'https://new.example/link'},kk,done,'10/10/2026'));
 const p=again(['123','KrzysztofKruk','WIP','10/9/2026','456','https://old.example/link','note']);
 const wrote=Object.fromEntries([...p.data,...p.userEnteredData].map(d=>[d.range.slice(-2),d.values[0][0]]));
 assert.deepEqual(wrote,{C2:'Complete',D2:'10/10/2026',E2:'789',F2:'https://new.example/link'});
 // A row that was never reopened keeps a filled date, final ID and link, as before.
 const q=again(['123','KrzysztofKruk','','10/1/2026','111','https://kept.example/link','']);
 assert.deepEqual(Object.fromEntries([...q.data,...q.userEnteredData].map(d=>[d.range.slice(-2),d.values[0][0]])),{C2:'Complete'});
 // WIP under another player's name: their date, ID and link are not replaced.
 const r=again(['123','Nseraf','WIP','10/1/2026','111','https://kept.example/link','']);
 assert.equal([...r.data,...r.userEnteredData].some(d=>/[DEF]2$/.test(d.range)),false);
});
test('a claim marks the row WIP on the retina sheet, a completion replaces it, a release clears it',()=>{
 const who={id:'mine',display_name:'Nseraf',username:'Nseraf'};
 const head=['Start SegID','Proofreader','Status','Date Started','Date Complete','Final SegID','Final Link','Notes'];
 const ds='stroeh_mouse_retina';
 const held={assigned_to:'mine',dataset:ds,segment_id:'123',status:'in_progress',final_segment_id:'456'};
 const run=(action,row,t=held,extra={})=>planSheetUpdate([head,row],'cells','123',sheetValues({dataset:ds,segmentId:'123',action,...extra},who,t,'10/13/2026'));
 const at=(plan,col)=>[...plan.data,...(plan.userEnteredData||[])].find(d=>d.range==="'cells'!"+col+'2')?.values[0][0];
 // Claim: name, WIP, and the day.
 const c=run('claim',['123','','','','','','','']);
 assert.equal(at(c,'B'),'Nseraf'); assert.equal(at(c,'C'),'WIP'); assert.equal(at(c,'D'),'10/13/2026');
 // A Status that is already there is never replaced.
 for (const st of ['Need Help','Complete','Complete (cut off)',"Can't Complete",'Not BC']) assert.equal(at(run('claim',['123','','' + st,'','','','','']),'C'),undefined,st);
 // Completing replaces WIP with the status chosen.
 const done=run('complete',['123','Nseraf','WIP','10/13/2026','','','',''],{...held,status:'completed'},{status:'Complete (cut off)'});
 assert.equal(at(done,'C'),'Complete (cut off)');
 // Releasing clears the name, the day, and the WIP that came with them.
 const rel=run('release',['123','Nseraf','WIP','10/13/2026','','','','']);
 assert.equal(at(rel,'B'),''); assert.equal(at(rel,'C'),''); assert.equal(at(rel,'D'),'');
 // Someone else's WIP row is left alone.
 assert.deepEqual(run('release',['123','annkri','WIP','10/13/2026','','','','']).data,[]);
 // A row waiting on a gamemaster keeps everything.
 assert.deepEqual(run('release',['123','Nseraf','Need Help','10/13/2026','','','','']).data,[]);
});
test('a sheet not set up for it is never written a status on claim',()=>{
 const who={id:'mine',display_name:'Nseraf'};
 const t={assigned_to:'mine',dataset:'pinky_nf_v2',segment_id:'123',status:'in_progress'};
 const plan=planSheetUpdate([['Segment ID','Proofreader','Status'],['123','','']],'cells','123',sheetValues({dataset:'pinky_nf_v2',segmentId:'123',action:'claim'},who,t,'now'));
 assert.ok(![...plan.data,...(plan.userEnteredData||[])].some(d=>d.range.endsWith('C2')));
});
test('a type the player gave goes to "CitSci Suggested Type", never "AI-predicted BC type"; a sheet without the column skips it',()=>{
 const header=['Start SegID','Proofreader','Status','Date Complete','Final SegID','Final Link','Notes','AI-predicted BC type','CitSci Suggested Type'];
 const row=['123','','','','','','','t3a',''];
 const t={...task,dataset:'stroeh_mouse_retina'};
 const plan=planSheetUpdate([header,row],'Focused BCs','123',sheetValues({...input,dataset:'stroeh_mouse_retina',cellType:'  t3b \n'},me,t,'9/28/2026'));
 const cells=[...plan.data,...plan.userEnteredData].map(x=>[header[x.range.split('!')[1].replace(/\d+$/,'').charCodeAt(0)-65],x.values[0][0]]);
 assert.deepEqual(cells.filter(([h])=>/type/i.test(h)),[['CitSci Suggested Type','t3b']]);
 // No type given: the column is left alone.
 const none=planSheetUpdate([header,row],'s','123',sheetValues({...input,dataset:'stroeh_mouse_retina'},me,t,'now'));
 assert.ok(![...none.data,...none.userEnteredData].some(x=>x.range.includes('!I')));
 // A sheet without the column: the rest is still written.
 assert.doesNotThrow(()=>planSheetUpdate([header.slice(0,8),row.slice(0,8)],'s','123',sheetValues({...input,dataset:'stroeh_mouse_retina',cellType:'t3b'},me,t,'now')));
 assert.throws(()=>sheetValues({...input,dataset:'stroeh_mouse_retina',cellType:'x'.repeat(121)},me,t,'now'),/120/);
});

// ── Reviews hold the count; new players are flagged (Celia 2026-11-06) ────
const RH=[...QH,'Review status','Player Link','Player Notes','Review accepted'];
const rrow=(over={})=>{const r=[...qrow(),'','','',''];for(const [k,v] of Object.entries(over)) r[RH.indexOf(k)]=v;return r;};
test('quests: a review waiting on the player holds the row, and only the hold leaves the sheet',()=>{
 const st=['Send Review','Review Sent','Reviewed','Complete','New Player',''];
 const rows=questRows([RH,...st.map((s,i)=>rrow({'Latest SegID':String(i+1),'Review status':s,'Cilium status':'Cilium annotated'}))]);
 assert.deepEqual(rows.map(r=>r.held),[true,true,false,false,false,false]);
 assert.equal(JSON.stringify(rows).includes('Review Sent'),false);
});
test('quests: a new player\'s first ten submits are marked New Player, only into an empty Review status',()=>{
 const {isNewPlayerSubmit,NEW_PLAYER_QUESTS}=require('./sheet-policy');
 assert.equal(NEW_PLAYER_QUESTS,10);
 const done=n=>Array.from({length:n},(_,i)=>({segmentId:String(100+i),annotator:'Amy Sterling',status:'Cilium annotated'}));
 assert.equal(isNewPlayerSubmit([],qme,'1'),true);
 assert.equal(isNewPlayerSubmit(done(9),qme,'1'),true,'the tenth');
 assert.equal(isNewPlayerSubmit(done(10),qme,'1'),false,'the eleventh');
 assert.equal(isNewPlayerSubmit([...done(9),{segmentId:'1',annotator:'Amy Sterling',status:'Need help'}],qme,'1'),true,'a resubmit does not count itself');
 assert.equal(isNewPlayerSubmit([...done(9),{segmentId:'9',annotator:'Amy Sterling',status:''}],qme,'1'),true,'a claim is not a quest yet');
 assert.equal(isNewPlayerSubmit(Array.from({length:12},(_,i)=>({segmentId:String(i),annotator:'Nseraf',status:'No cilium'})),qme,'1'),true,'others do not count');
 const link='https://pyr.example/#!x';
 const input={action:'quest_submit',segmentId:'720575940561794892',status:'Cilium annotated',link};
 const flagged=planQuestUpdate([RH,rrow()],'s',quest,input,qme,'11/6/2026',{newPlayer:true});
 assert.equal(cols(flagged)['Review status'],'New Player');
 assert.ok(flagged.userEnteredData.some(x=>x.values[0][0]==='New Player') && !flagged.data.some(x=>x.values[0][0]==='New Player'),'New Player goes in as typed (report 747)');
 assert.equal(cols(planQuestUpdate([RH,rrow()],'s',quest,input,qme,'11/6/2026'))['Review status'],undefined);
 assert.equal(cols(planQuestUpdate([RH,rrow({'Annotator Name':'Amy Sterling','Review status':'Review Sent'})],'s',quest,input,qme,'11/6/2026',{newPlayer:true}))['Review status'],undefined,'a review under way is kept');
 // A sheet without the column still takes the submit.
 assert.doesNotThrow(()=>planQuestUpdate([QH,qrow()],'s',quest,input,qme,'11/6/2026',{newPlayer:true}));
});
test('MEC: Complete replaces Axon complete (the upgrade), never the other way, and only on MEC',()=>{
 const header=['Segment ID','Proofreader','Status','Date Ended'];
 const statusAfter=(dataset,status,was)=>{
  const plan=planSheetUpdate([header,['123','Someone',was,'']],'Cells','123',sheetValues({...input,dataset,status},me,{...task,dataset},'11/14/2026'));
  return Object.fromEntries([...plan.data,...plan.userEnteredData].map(x=>[x.range.split('!')[1],x.values[0][0]])).C2;
 };
 assert.equal(statusAfter('pni_mec','Complete','Axon complete'),'Complete');
 assert.equal(statusAfter('pni_mec',undefined,'Axon complete'),'Complete');
 assert.equal(statusAfter('pni_mec','Axon complete','Complete'),undefined);
 assert.equal(statusAfter('pni_mec','Axon complete','WIP'),'Axon complete');
});

test('the leaderboard copy takes only cells with a player on them, held ones without a status',()=>{
 const {questMirrorRows}=require('./sheet-policy');
 const rows=[{segmentId:'1',annotator:'Ann',status:'Cilium annotated',date:'11/27/2026'},
  {segmentId:'2',annotator:'',status:'',date:''},{segmentId:'3',annotator:'  ',status:'',date:''},
  {segmentId:'4',annotator:'Bo',status:'No cilium',date:'11/26/2026',held:true}];
 assert.deepEqual(questMirrorRows(rows),[
  {segment_id:'1',annotator:'Ann',status:'Cilium annotated',date:'11/27/2026'},
  {segment_id:'4',annotator:'Bo',status:'',date:'11/26/2026'}]);
 assert.deepEqual(questMirrorRows(Array.from({length:6000},(_,i)=>({segmentId:String(i),annotator:''}))),[]);
 assert.deepEqual(questMirrorRows(null),[]);
});
