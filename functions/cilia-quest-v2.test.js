// Cilia Quest 2: the centriole predictions sheet (read 2026-12-01).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QUESTS,questFor,questRows,questListFor,questMirrorRows,planQuestUpdate}=require('./sheet-policy');
const {questList,syncQuest,forgetQuestReads}=require('./sheet-sync');
const me={id:'mine',display_name:'Pat Player',username:'pat'};
const H=['Index','Soma Coords','Latest SegID','SegID used','Cell Class','Cell Class (machine)','Confidence Cell Class \n(machine)','Cell Type','Cell Type \n(machine)','Confidence Cell Type \n(machine)','Machine soma \nlocation','Neuroglancer predictions link','Centriole 1','Score 1','Centriole 2','Score 2','Distance 1-2 (nm)','Flag','Search radius (um)','Model','Centriole 1 correct','Centriole 2 correct','Centriole 1 is...','Centriole 2 is...','Cilium status','Cilium split or \nmerged?','Annotated link','Notes','Checked by','Date','Basal body coords','Daughter centriole coords'];
const row=(over={})=>{const r=['H1745','23889, 20875, 834','720575940559865187','720575940559865180','AC','AC','1.00','ON SAC','','0.96','GCL','https://spelunker.cave-explorer.org/#!middleauth+https://global.daf-apis.com/nglstate/api/v1/6347932450684928','23867, 20922, 856','0.546','23948, 20973, 866','0.318','1583','','8','m'];while(r.length<H.length) r.push('');for(const [k,v] of Object.entries(over)) {assert.ok(H.includes(k),k);r[H.indexOf(k)]=v;}return r;};
const quest=QUESTS.retina_cilia_v2, cell={quest:'retina_cilia_v2',segmentId:'720575940559865180',index:'H1745',soma:'23889, 20875, 834'};
const colIdx=L=>[...L].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
const cols=plan=>Object.fromEntries([...plan.data,...plan.userEnteredData].map(x=>[H[colIdx(x.range.split('!')[1].replace(/\d+$/,''))],x.values[0][0]]));
const link='https://x.test/#!middleauth+https://global.brain-wire-test.org/nglstate/api/v1/1';
const submit={...cell,action:'quest_submit',status:'Cilium annotated',splitMerged:'',link,notes:'',checks:[{correct:'Yes',is:'The basal body'},{correct:'No',is:'The daughter centriole'}],basal:'',daughter:'23950, 20970, 860'};
const plan=(r,input)=>planQuestUpdate([H,r],'centriole_predictions',quest,input,me,'12/1/2026');

test('the list carries the predictions, and never matches one column for another',()=>{
 const rows=questRows([H,row(),row({'Index':'G2845','SegID used':'5','Centriole 2':'','Flag':'1 prediction(s)'})],quest);
 assert.equal(rows[0].segmentId,'720575940559865180');
 assert.equal(rows[0].latest,'720575940559865187');
 assert.deepEqual(rows[0].predictions,['23867, 20922, 856','23948, 20973, 866']);
 assert.deepEqual(rows[1].predictions,['23867, 20922, 856','']);
 assert.deepEqual([rows[0].cellType,rows[0].notes,rows[0].annotator,rows[0].status],['ON SAC','','','']);
 assert.deepEqual(Object.keys(questListFor(rows,me).rows[1]).sort(),['cellClass','cellType','flag','index','latest','predictions','segmentId','soma','startLink']);
});
test('rows are found by Index and Soma Coords, whatever the segment ID says',()=>{
 assert.throws(()=>questFor({quest:'retina_cilia_v2',action:'quest_claim',segmentId:'1'}),/index and soma/);
 assert.throws(()=>questFor({...cell,action:'quest_claim',soma:'here'}),/index and soma/);
 assert.doesNotThrow(()=>questFor({quest:'retina_cilia_v2',action:'quest_list'}));
 assert.doesNotThrow(()=>questFor({quest:'retina_cilia',action:'quest_claim',segmentId:'1'}),'v1 asks for nothing new');
 const edited=row({'SegID used':'999','Soma Coords':'[23889 20875 834]'});
 const claim=planQuestUpdate([H,row({'Index':'X1'}),edited],'centriole_predictions',quest,{...cell,action:'quest_claim'},me,'12/1/2026');
 assert.deepEqual(claim.data.map(d=>d.range),["'centriole_predictions'!AC3"]);
 assert.throws(()=>plan(row({'Soma Coords':'1, 2, 3'}),{...cell,action:'quest_claim'}),/not in the quest sheet/);
 assert.throws(()=>planQuestUpdate([H,row(),row()],'s',quest,{...cell,action:'quest_claim'},me,'now'),/more than once/);
 assert.throws(()=>plan(row({'Checked by':'Someone'}),{...cell,action:'quest_claim'}),/Someone else/);
});
test('a submit writes the answers, the player\'s own coordinates and the date',()=>{
 const p=plan(row({'Checked by':'Pat Player'}),submit);
 // Centriole 2 is "No": which one it is stays empty, whatever was sent.
 assert.deepEqual(cols(p),{'Centriole 1 correct':'Yes','Centriole 2 correct':'No','Centriole 1 is...':'The basal body','Cilium status':'Cilium annotated','Annotated link':link,'Date':'12/1/2026','Daughter centriole coords':'23950, 20970, 860'});
 assert.deepEqual(p.userEnteredData.map(x=>x.values[0][0]),['12/1/2026']);
 const both=c=>({...submit,checks:[{correct:'Yes',is:c},{correct:'Yes',is:c}]});
 assert.throws(()=>plan(row(),both('The basal body')),/cannot be the same/);
 assert.doesNotThrow(()=>plan(row(),both('unsure')));
 // Unspecified Centriole (Celia, report 769): a Yes, written as is; two of them are allowed.
 const un=cols(plan(row(),both('Unspecified Centriole')));
 assert.deepEqual([un['Centriole 1 correct'],un['Centriole 1 is...'],un['Centriole 2 is...']],['Yes','Unspecified Centriole','Unspecified Centriole']);
 for(const bad of [{checks:undefined},{checks:[{correct:'yes'},{correct:'No'}]},{checks:[{correct:'Yes',is:''},{correct:'No'}]},{checks:[{correct:'Yes',is:'=1'},{correct:'No'}]},{checks:[{correct:['Yes']},{correct:'No'}]},{basal:'=1'},{daughter:'1, 2'},{status:'Done'}])
  assert.throws(()=>plan(row(),{...submit,...bad}),undefined,JSON.stringify(bad));
 const none=cols(plan(row({'Centriole 1':'','Centriole 2':'','Flag':'0 prediction(s)'}),{...submit,basal:'1, 2, 3'}));
 assert.equal(none['Centriole 1 correct'],undefined);
 assert.equal(none['Basal body coords'],'1, 2, 3');
 const again=cols(plan(row({'Checked by':'Pat Player','Cilium status':'Need help','Centriole 1 is...':'The basal body','Daughter centriole coords':'9, 9, 9'}),{...submit,checks:[{correct:'No'},{correct:'unsure'}],daughter:''}));
 assert.equal(again['Centriole 1 is...'],'');
 assert.equal(again['Daughter centriole coords'],'');
});
// The sheet as it is since 2026-12-04: Main (a Priority column, no columns
// for the player's marks, most rows with no "SegID used" yet) and the first
// cells' tab. The fake answers the three kinds of read the server makes.
const HM=[...H.slice(0,11),'Priority',...H.slice(11,30)];
const mainRow=(over={},priority='')=>{const r=row(over);return [...r.slice(0,11),priority,...r.slice(11,30)];};
const fakeSheet=tabs=>{
 const reads=[], writes=[];
 const cut=range=>{
  const [,title,c1,r1,c2,r2]=/^'(.+)'!([A-Z]+)(\d+):([A-Z]+)(\d*)$/.exec(range), g=tabs[title];
  const out=g.slice(r1-1,r2?Number(r2):g.length).map(r=>(r||[]).slice(colIdx(c1),colIdx(c2)+1));
  // Like the Sheets API: trailing empty cells and rows are left off.
  for(const r of out) while(r.length && r[r.length-1]==='') r.pop();
  while(out.length && !out[out.length-1].length) out.pop();
  return out;
 };
 const api=async(path,init)=>{
  if(path.includes('?fields=')) return {sheets:[{properties:{sheetId:1045779050,title:'Main'}},{properties:{sheetId:785542565,title:'centriole_predictions'}}]};
  if(init) {writes.push(...JSON.parse(init.body).data); return {};}
  if(path.includes('values:batchGet')) { const ranges=[...new URLSearchParams(path.split('?')[1]).getAll('ranges')]; reads.push(...ranges); return {valueRanges:ranges.map(r=>({values:cut(r)}))}; }
  const range=decodeURIComponent(path.split('/values/')[1].split('?')[0]); reads.push(range); return {values:cut(range)};
 };
 return {api,reads,writes};
};
test('through the sheet: Main is read by its predicted rows, and only the matched row is written',async()=>{
 const blank=i=>mainRow({'Index':i,'SegID used':'','Centriole 1':'','Centriole 2':'','Neuroglancer predictions link':''});
 const tabs={Main:[HM,blank('A4'),blank('A5'),mainRow({'Index':'E998','Soma Coords':'1, 2, 3','SegID used':'77'},'2'),blank('A7'),mainRow({'Index':'E895','Soma Coords':'4, 5, 6','SegID used':'78'},'1'),mainRow({'Index':'H378','Soma Coords':'7, 8, 9','SegID used':'79'},'3'),blank('A9')],
  centriole_predictions:[H,row({'Index':'Z9','Checked by':'Someone Else','Cilium status':'No cilium'}),row()]};
 const {api,reads,writes}=fakeSheet(tabs);
 forgetQuestReads();
 const list=await questList('retina_cilia_v2',null,api);
 assert.deepEqual(list.map(r=>r.index),['E998','E895','H378','Z9','H1745'],'the predicted cells of Main, then the first cells');
 assert.deepEqual(questListFor(list,me).rows.map(r=>r.index),['E895','E998','H378','H1745'],'offered by Priority; the first cells, with none, after');
 assert.deepEqual(reads.filter(r=>r.startsWith("'Main'")),["'Main'!A1:AZ10","'Main'!D2:D","'Main'!A4:AZ4","'Main'!A6:AZ7"],'never the whole of Main');
 // A cell of Main: its own row, and the marks go in the note (no column for them).
 const e895={quest:'retina_cilia_v2',segmentId:'78',index:'E895',soma:'4, 5, 6'};
 reads.length=0;
 await syncQuest({...e895,action:'quest_claim'},me,null,api);
 assert.deepEqual(writes,[{range:"'Main'!AD6",values:[['Pat Player']]}]);
 assert.deepEqual(reads,["'Main'!A1:AZ10","'Main'!A6:AZ6"],'a claim reads the header and its one row');
 // The claim shows in the next list with no read at all (Ames 2026-12-04: faster).
 reads.length=0;
 assert.equal((await questList('retina_cilia_v2',null,api)).find(r=>r.index==='E895').annotator,'Pat Player');
 assert.deepEqual(reads,[],'the list after a write is made from what is kept');
 tabs.Main[5][HM.indexOf('Checked by')]='Pat Player'; writes.length=0;
 await syncQuest({...submit,...e895,notes:'Looks good.'},me,null,api);
 const wrote=Object.fromEntries(writes.map(w=>[HM[colIdx(w.range.split('!')[1].replace(/\d+$/,''))],w.values[0][0]]));
 assert.ok(writes.every(w=>/^'Main'![A-Z]+6$/.test(w.range)),writes.map(w=>w.range).join());
 assert.equal(wrote['Notes'],'Looks good. Daughter centriole marked at 23950, 20970, 860.');
 assert.equal(wrote['Cilium status'],'Cilium annotated');
 // A first cell: found on its own tab, written there, marks in their column.
 writes.length=0;
 await syncQuest({...cell,action:'quest_claim'},me,null,api);
 assert.deepEqual(writes,[{range:"'centriole_predictions'!AC3",values:[['Pat Player']]}]);
 tabs.centriole_predictions[2]=row({'Checked by':'Pat Player'}); writes.length=0;
 await syncQuest(submit,me,null,api);
 assert.ok(writes.every(w=>/^'centriole_predictions'![A-Z]+3$/.test(w.range)));
 assert.ok(writes.some(w=>w.range.endsWith('!AF3') && w.values[0][0]==='23950, 20970, 860'));
 await assert.rejects(syncQuest({...cell,index:'Q1',action:'quest_claim'},me,null,api),/not in the quest sheet/);
 // A cell on both tabs is listed once, as the copy somebody has worked on.
 tabs.Main.push(mainRow({'Index':'Z9'},'9'));
 // A row another player took since the kept read is refused from the fresh row.
 tabs.Main[3][HM.indexOf('Checked by')]='Someone Else';
 await assert.rejects(syncQuest({quest:'retina_cilia_v2',segmentId:'77',index:'E998',soma:'1, 2, 3',action:'quest_claim'},me,null,api),/Someone else has this cell/);
 // A row the lab moved is found again by reading the tab.
 tabs.Main.splice(1,0,blank('A3')); writes.length=0;
 await syncQuest({quest:'retina_cilia_v2',segmentId:'79',index:'H378',soma:'7, 8, 9',action:'quest_claim'},me,null,api);
 assert.deepEqual(writes,[{range:"'Main'!AD8",values:[['Pat Player']]}]);
 tabs.Main[7][HM.indexOf('Checked by')]='Pat Player';
 forgetQuestReads();
 // The second read of a tab asks for the header and the column together.
 reads.length=0; await questList('retina_cilia_v2',null,api); forgetQuestReads(); 
 const merged=await questList('retina_cilia_v2',null,api);
 assert.deepEqual(merged.filter(r=>r.index==='Z9').map(r=>r.annotator),['Someone Else']);
 assert.deepEqual(questMirrorRows(questRows([H,row({'Checked by':'Pat Player','Cilium status':'No cilium','Date':'12/1/2026'})],quest)),[{segment_id:'720575940559865180',annotator:'Pat Player',status:'No cilium',date:'12/1/2026'}]);
});
test('open cells go out by Priority, the lowest first, wherever the column sits',()=>{
 const HP=['Priority',...H], pr=(p,i)=>[p,...row({'Index':i})];
 const grid=[HP,pr('3','A1'),pr('','A2'),pr('1','A3'),pr('2','A4'),pr('1','A5'),pr('x','A6'),[ '0',...row({'Index':'A7','Checked by':'Someone Else'})],['5',...row({'Index':'A8','Checked by':'Pat Player'})]];
 const rows=questRows(grid,quest), out=questListFor(rows,me);
 assert.equal(rows[0].segmentId,'720575940559865180','the other columns are still found by name');
 assert.deepEqual(out.rows.filter(r=>!r.annotator).map(r=>r.index),['A3','A5','A4','A1','A2','A6']);
 assert.deepEqual(out.counts,{open:6,taken:1,done:0,total:8});
 assert.ok(out.rows.every(r=>!('priority' in r)),'the number stays on the server');
 assert.deepEqual(questListFor(rows,me,2).rows.filter(r=>!r.annotator).map(r=>r.index),['A3','A5'],'the first cells sent are the first in priority');
 assert.deepEqual(questListFor(questRows([H,row({'Index':'B1'}),row({'Index':'B2'})],quest),me).rows.map(r=>r.index),['B1','B2'],'no Priority column: the sheet order, as before');
 assert.doesNotThrow(()=>planQuestUpdate(grid,'centriole_predictions',quest,{...cell,index:'A3',action:'quest_claim'},me,'12/4/2026'));
});
