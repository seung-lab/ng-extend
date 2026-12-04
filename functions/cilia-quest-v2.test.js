// Cilia Quest 2: the centriole predictions sheet (read 2026-12-01).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QUESTS,questFor,questRows,questListFor,questMirrorRows,planQuestUpdate}=require('./sheet-policy');
const {questList,syncQuest}=require('./sheet-sync');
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
 for(const bad of [{checks:undefined},{checks:[{correct:'yes'},{correct:'No'}]},{checks:[{correct:'Yes',is:''},{correct:'No'}]},{checks:[{correct:'Yes',is:'=1'},{correct:'No'}]},{checks:[{correct:['Yes']},{correct:'No'}]},{basal:'=1'},{daughter:'1, 2'},{status:'Done'}])
  assert.throws(()=>plan(row(),{...submit,...bad}),undefined,JSON.stringify(bad));
 const none=cols(plan(row({'Centriole 1':'','Centriole 2':'','Flag':'0 prediction(s)'}),{...submit,basal:'1, 2, 3'}));
 assert.equal(none['Centriole 1 correct'],undefined);
 assert.equal(none['Basal body coords'],'1, 2, 3');
 const again=cols(plan(row({'Checked by':'Pat Player','Cilium status':'Need help','Centriole 1 is...':'The basal body','Daughter centriole coords':'9, 9, 9'}),{...submit,checks:[{correct:'No'},{correct:'unsure'}],daughter:''}));
 assert.equal(again['Centriole 1 is...'],'');
 assert.equal(again['Daughter centriole coords'],'');
});
test('through the sheet: the whole width is read, and only the matched row is written',async()=>{
 const grid=[H,row({'Index':'Z9'}),row()], reads=[], writes=[];
 const api=async(path,init)=>{
  if(path.includes('?fields=')) return {sheets:[{properties:{sheetId:785542565,title:'centriole_predictions'}}]};
  if(init) {writes.push(...JSON.parse(init.body).data); return {};}
  reads.push(decodeURIComponent(path.split('/values/')[1].split('?')[0])); return {values:grid};
 };
 await syncQuest({...cell,action:'quest_claim'},me,null,api);
 assert.ok(reads.every(r=>r.endsWith('!A1:AZ')),reads.join());
 assert.deepEqual(writes,[{range:"'centriole_predictions'!AC3",values:[['Pat Player']]}]);
 grid[2]=row({'Checked by':'Pat Player'}); writes.length=0;
 await syncQuest(submit,me,null,api);
 assert.ok(writes.every(w=>/![A-Z]+3$/.test(w.range)));
 assert.equal((await questList('retina_cilia_v2',null,api)).length,2);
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
