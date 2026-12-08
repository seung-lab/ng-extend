const {test}=require('node:test');
const assert=require('node:assert/strict');
const {authorizeData,isPersonalProfileEdit,PUBLIC_USER_COLUMNS}=require('./community-data');
const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222';
const user={who:{email:'player@example.invalid',caveId:123},me:{id:a,display_name:'Player'},groups:[4],isAdmin:false,now:'2026-09-27T00:00:00.000Z'};
const anon={groups:[],isAdmin:false,now:user.now};
function plan(table,method='GET',query='',body,ctx=user){return authorizeData({table,method,query,body},ctx);}
test('anonymous cannot enumerate private email or internal triage',()=>{
 assert.throws(()=>plan('users','GET','select=middleauth_email',undefined,anon),/Sign in/);
 assert.throws(()=>plan('feedback_triage','GET','',undefined,anon),/Admins only/);
 assert.throws(()=>plan('site_issues','GET','',undefined,anon),/Sign in/);
 assert.equal(plan('users','GET','',undefined,anon).query.get('select'),PUBLIC_USER_COLUMNS);
 assert.equal(plan('admins','GET','',undefined,anon).query.get('and'),'(id.is.null)');
});
test('hostile query cannot remove notification or private-link ownership',()=>{
 for(const table of ['working_links','notifications']){
   const filter = table === 'working_links' ? 'user_id' : 'target_id';
   const p=plan(table,'GET',`and=(id.neq.null)&or=(id.neq.null)&${filter}=eq.${b}`);
   assert.match(p.query.get('and'),new RegExp(a));
   assert.doesNotMatch(p.query.get('and'),/neq.null/);
 }
 const p=plan('notifications','GET','',undefined,anon);
 assert.match(p.query.get('and'),/target_type.eq.all/);
 assert.doesNotMatch(p.query.get('and'),/target_type.eq.user/);
});
test('a stopped notification is kept for whoever asks for it by id, and only if it was meant for them',()=>{
 const listed=plan('notifications','GET','select=*').query.get('and');
 assert.match(listed,/expires_at\.gt\./);                       // the feed: nothing past its stop time
 for(const q of ['id=in.(12,15,90)','id=eq.12']) {
  const kept=plan('notifications','GET','select=*&'+q).query.get('and');
  assert.doesNotMatch(kept,/expires_at/);                       // by id: the stop time does not hide it
  assert.match(kept,/target_type\.eq\.all/);                    // still only what was meant for them
  assert.match(kept,new RegExp('target_id\\.eq\\.'+a));
  assert.match(kept,/send_at\.lte\./);                          // and never before it was sent
 }
 // Anything that is not a plain list of ids keeps the stop time.
 for(const q of ['id=gt.0','id=not.is.null','id=in.(1,2);drop','id=neq.5'])
  assert.match(plan('notifications','GET','select=*&'+q).query.get('and'),/expires_at\.gt\./);
 assert.doesNotMatch(plan('notifications','GET','id=in.(12)',undefined,anon).query.get('and'),/target_type\.eq\.user/);
});
test('profile mutations cannot reassign identity or edit someone else',()=>{
 const p=plan('users','PATCH',`id=eq.${b}`,{id:b,middleauth_email:'victim@example.invalid',cave_user_id:999,total_edits:999999,display_name:'Player'});
 assert.equal(p.query.get('and'),`(id.eq.${a})`);
 assert.deepEqual(p.body,{cave_user_id:123,total_edits:999999,display_name:'Player'});
 assert.throws(()=>plan('users','POST','on_conflict=id',{id:b,display_name:'Player'}),/conflict/);
});
test('new profiles derive identity exclusively from verification',()=>{
 const lookup=plan('users','GET','select=id&middleauth_email=eq.player@example.invalid',undefined,{...user,me:null});
 assert.equal(lookup.query.get('and'),'(id.is.null)');
 const p=plan('users','POST','select=id',{middleauth_email:'victim@example.invalid',cave_user_id:999,display_name:'New'}, {...user,me:null});
 assert.deepEqual(p.body,{display_name:'New',middleauth_email:user.who.email,cave_user_id:123});
});
test('group enrollment and direct triage writes require authority',()=>{
 const permitted=plan('user_group_members','POST','on_conflict=group_id,user_id',{group_id:4,user_id:b},{...user,isAdmin:true});
 assert.equal(permitted.body.added_by,a);
 assert.throws(()=>plan('user_group_members','POST','',{group_id:4,user_id:a}),/Admins only/);
 assert.throws(()=>plan('feedback_triage','PATCH','',{impl_state:'deploy_queued'}),/verified action/);
 assert.throws(()=>plan('working_links','POST','',{shared_group_id:999}),/member/);
});
test('upsert forces the authenticated owner and accepts only the compound read key',()=>{
 const p=plan('notification_reads','POST','on_conflict=notification_id,user_id&columns="id","user_id","notification_id","dismissed"',[{id:5,user_id:b,notification_id:7,dismissed:true}]);
 assert.equal(p.query.has('columns'),false);
 assert.deepEqual(p.body,[{notification_id:7,dismissed:true,user_id:a}]);
 assert.throws(()=>plan('notification_reads','POST','on_conflict=id',{id:5,notification_id:7}),/conflict/);
});
test('projections cannot bypass privacy through aliases or relationships',()=>{
 for(const select of ['email:middleauth_email','other:admins(*)','*,admins(*)','users(*)']) assert.throws(()=>plan('users','GET','select='+select),/projection/);
 assert.throws(()=>plan('../admins'),/Unsupported table/);
 assert.throws(()=>plan('users','GET','limit=100000'),/Invalid limit/);
});
test('report ownership and displayed author are server-derived',()=>{
 const p=plan('site_issues','POST','',{message:'A test',user_id:b,user_name:'Nurro'});
 assert.deepEqual(p.body,{message:'A test',user_id:a,user_name:'Player'});
});
test('players delete only their own chat messages; admins any; nobody edits',()=>{
 const own=plan('chat_messages','DELETE','id=eq.7');
 assert.equal(own.query.get('and'),`(user_id.eq.${a})`);
 // A hostile scope cannot widen it.
 const hostile=plan('chat_messages','DELETE',`id=eq.7&and=(user_id.eq.${b})`);
 assert.equal(hostile.query.get('and'),`(user_id.eq.${a})`);
 const adm=plan('chat_messages','DELETE','id=eq.7',undefined,{...user,isAdmin:true});
 assert.equal(adm.query.has('and'),false);
 assert.throws(()=>plan('chat_messages','DELETE',''),/message id/);
 assert.throws(()=>plan('chat_messages','PATCH','id=eq.7',{text:'edited'}),/Admins only/);
 assert.throws(()=>plan('chat_messages','DELETE','id=eq.7',undefined,anon),/Sign in/);
});
test('chat presence identity and time are server-derived',()=>{
 const p=plan('chat_presence','POST','on_conflict=user_id',{user_id:b,name:'Admin',last_seen_at:'2099-01-01T00:00:00Z',joined_at:'2000-01-01T00:00:00Z'});
 assert.deepEqual(p.body,{user_id:a,name:'Player',last_seen_at:user.now});
 // The dataset on screen is the one thing the client may add, as a plain tag.
 assert.deepEqual(plan('chat_presence','POST','on_conflict=user_id',{dataset:'stroeh_mouse_retina',name:'X'}).body,{user_id:a,name:'Player',last_seen_at:user.now,dataset:'stroeh_mouse_retina'});
 assert.deepEqual(plan('chat_presence','POST','on_conflict=user_id',{dataset:'<b>not a tag</b>'}).body,{user_id:a,name:'Player',last_seen_at:user.now});
 assert.deepEqual(plan('chat_presence','POST','on_conflict=user_id',{dataset:42}).body,{user_id:a,name:'Player',last_seen_at:user.now});
 // Time in Pyr: an area tag and whether in use; anything else is dropped
 assert.deepEqual(plan('chat_presence','POST','on_conflict=user_id',{dataset:'stroeh_mouse_retina',area:'cell_library',active:true}).body,{user_id:a,name:'Player',last_seen_at:user.now,dataset:'stroeh_mouse_retina',area:'cell_library',active:true});
 assert.deepEqual(plan('chat_presence','POST','on_conflict=user_id',{area:'viewer',active:'yes'}).body,{user_id:a,name:'Player',last_seen_at:user.now,area:'viewer',active:false});
 assert.deepEqual(plan('chat_presence','POST','on_conflict=user_id',{area:'<script>',active:true}).body,{user_id:a,name:'Player',last_seen_at:user.now});
 assert.throws(()=>plan('chat_presence','POST','',{}),/conflict/);
 assert.throws(()=>plan('chat_presence','PATCH','',{}),/heartbeat/);
 assert.throws(()=>plan('chat_presence','POST','on_conflict=user_id',{},anon),/Sign in/);
 const leave=plan('chat_presence','DELETE',`user_id=eq.${b}`);
 assert.equal(leave.query.get('and'),`(user_id.eq.${a})`);
 assert.equal(plan('chat_presence','GET','last_seen_at=gte.2026-09-27T00:00:00Z',undefined,anon).table,'chat_presence');
});
test('saved-link screenshots must be our own uploads',()=>{
 const ok='https://javthknksdcrlhiaaptj.supabase.co/storage/v1/object/public/admin-uploads/eyewire-ii/x.png';
 assert.equal(plan('working_links','POST','',{title:'t',url:'https://x.test/#!a',screenshot_url:ok}).body.screenshot_url,ok);
 for(const bad of ['https://evil.test/x.png','http://javthknksdcrlhiaaptj.supabase.co/storage/v1/object/public/x.png','javascript:alert(1)'])
   assert.throws(()=>plan('working_links','POST','',{title:'t',url:'https://x.test/',screenshot_url:bad}),/uploaded through EyeWire/);
 assert.equal(plan('working_links','PATCH','id=eq.3',{screenshot_url:null}).body.screenshot_url,null);
});
test('chat cannot forge a staff role, sender or official notice',()=>{
 const p=plan('chat_messages','POST','',{text:'hello',name:'Admin',rank:'admin',user_id:b});
 assert.equal(p.body.user_id,a);assert.equal(p.body.rank,'player');assert.equal(p.body.name,'Player');
 // The rank says whether the sender has production access, as the server found it.
 const chatAs=production=>authorizeData({table:'chat_messages',method:'POST',query:'',body:{text:'hello',rank:'eyewirer'}},{...user,production}).body.rank;
 assert.deepEqual([chatAs(true),chatAs(false),chatAs(null),chatAs(undefined)],['eyewirer','explorer','player','player']);
 assert.throws(()=>plan('chat_messages','POST','',{text:'hello',notification_id:1}),/admin/);
 assert.throws(()=>plan('chat_messages','POST','',{text:'hello'},anon),/Sign in/);
});
test('chat reactions are your own, from the offered set, and removable only by you',()=>{
 const p=plan('chat_reactions','POST','',{message_id:'33333333-3333-4333-8333-333333333333',emoji:'\u{1F525}',user_id:b,name:'Admin'});
 assert.equal(p.body.user_id,a);assert.equal(p.body.name,'Player');assert.equal(p.body.message_id,'33333333-3333-4333-8333-333333333333');
 assert.throws(()=>plan('chat_reactions','POST','',{message_id:'33333333-3333-4333-8333-333333333333',emoji:'<script>'}),/Unsupported reaction/);
 assert.equal(plan('chat_reactions','POST','',{message_id:'33333333-3333-4333-8333-333333333333',emoji:':pyr-gem:'}).body.emoji,':pyr-gem:');
 assert.throws(()=>plan('chat_reactions','POST','',{message_id:'33333333-3333-4333-8333-333333333333',emoji:':pyr-gem'}),/Unsupported reaction/);
 assert.throws(()=>plan('chat_reactions','POST','',{message_id:42,emoji:'\u{1F525}'}),/Unknown message/);
 assert.throws(()=>plan('chat_reactions','POST','',{message_id:'33333333-3333-4333-8333-333333333333',emoji:'\u{1F525}'},anon),/Sign in/);
 assert.throws(()=>plan('chat_reactions','PATCH','id=eq.1',{emoji:'\u{1F525}'}),/cannot be edited/);
 assert.throws(()=>plan('chat_reactions','DELETE','message_id=eq.42'),/message and emoji/);
 const del=plan('chat_reactions','DELETE',`message_id=eq.42&emoji=eq.x&user_id=eq.${b}`);
 assert.equal(del.query.get('and'),`(user_id.eq.${a})`);
 assert.equal(plan('chat_reactions','GET','message_id=in.(1,2)',undefined,anon).table,'chat_reactions');
});
test('site issues can carry a console log, within a size limit',()=>{
 const p=plan('site_issues','POST','',{category:'bug',message:'m',console_log:'10:00:00 WARN x'});
 assert.equal(p.body.console_log,'10:00:00 WARN x'); assert.equal(p.body.user_id,a);
 assert.throws(()=>plan('site_issues','POST','',{category:'bug',message:'m',console_log:'x'.repeat(40001)}),/too large/);
 assert.throws(()=>plan('site_issues','POST','',{category:'bug',message:'m',console_log:{a:1}}),/too large/);
});
test('user settings are owner only, bounded, and upsert on user_id',()=>{
 const r=plan('user_settings','GET',`user_id=eq.${b}`);
 assert.equal(r.query.get('and'),`(user_id.eq.${a})`);
 assert.throws(()=>plan('user_settings','GET','',undefined,anon),/Sign in/);
 const w=plan('user_settings','POST','on_conflict=user_id',{user_id:b,settings:{chatMuted:true},evil:1});
 assert.equal(w.body.user_id,a);
 assert.deepEqual(w.body.settings,{chatMuted:true});
 assert.equal(w.body.evil,undefined);
 assert.throws(()=>plan('user_settings','POST','on_conflict=user_id',{settings:'x'}),/object/);
 assert.throws(()=>plan('user_settings','POST','on_conflict=user_id',{settings:{big:'x'.repeat(40000)}}),/too large/);
 assert.throws(()=>plan('user_settings','DELETE',''),/replaced/);
 assert.throws(()=>plan('user_settings','POST','on_conflict=id',{settings:{}}),/conflict/);
});
test('username and profile edits are personal; stats and other tables are not',()=>{
 assert.equal(isPersonalProfileEdit({table:'users',method:'PATCH',body:{username:'amy_r',updated_at:'x'}}),true);
 assert.equal(isPersonalProfileEdit({table:'users',method:'PATCH',body:{flag:'🇺🇸',bio:'hi'}}),true);
 assert.equal(isPersonalProfileEdit({table:'users',method:'PATCH',body:{username:'a',total_edits:999}}),false);
 assert.equal(isPersonalProfileEdit({table:'users',method:'PATCH',body:{last_edit_at:'x'}}),false);
 assert.equal(isPersonalProfileEdit({table:'chat_messages',method:'POST',body:{text:'x'}}),false);
 assert.equal(isPersonalProfileEdit({table:'users',method:'PATCH',body:{}}),false);
 const p=plan('users','PATCH',`id=eq.${b}`,{username:'amy_r'});
 assert.equal(p.query.get('and'),`(id.eq.${a})`);
});
test('saved views: owner only, one per dataset, bounded',()=>{
 const r=plan('user_views','GET',`user_id=eq.${b}&dataset=eq.pni_mec`);
 assert.equal(r.query.get('and'),`(user_id.eq.${a})`);
 assert.throws(()=>plan('user_views','GET','',undefined,anon),/Sign in/);
 const w=plan('user_views','POST','on_conflict=user_id,dataset',{user_id:b,dataset:'pni_mec',state:{layers:[]}});
 assert.equal(w.body.user_id,a); assert.deepEqual(w.body.state,{layers:[]});
 assert.throws(()=>plan('user_views','POST','on_conflict=user_id,dataset',{dataset:'x y',state:{}}),/dataset/);
 assert.throws(()=>plan('user_views','POST','on_conflict=user_id,dataset',{dataset:'d',state:[1]}),/viewer state/);
 assert.throws(()=>plan('user_views','POST','on_conflict=user_id,dataset',{dataset:'d',state:{big:'x'.repeat(250000)}}),/too large/);
 assert.throws(()=>plan('user_views','POST','on_conflict=id',{dataset:'d',state:{}}),/conflict/);
});
test('a player can report their own annotations total, as a sane counter',()=>{
 const p=plan('users','PATCH',`id=eq.${a}`,{total_annotations:42});
 assert.equal(JSON.stringify(p.body??p.rows).includes('"total_annotations":42'),true);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{total_annotations:-1}),/Invalid counter/);
 assert.equal(plan('users','GET','select=total_annotations',undefined,anon).query.get('select'),'total_annotations');
});
test('silver favorites: a short list of badge slugs, nothing else',()=>{
 const p=plan('users','PATCH',`id=eq.${a}`,{favorite_badges:['chisel','special-12']});
 assert.equal(JSON.stringify(p.body??p.rows).includes('"favorite_badges":["chisel","special-12"]'),true);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{favorite_badges:'chisel'}),/Invalid favorites/);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{favorite_badges:['a','b','c','d','e','f']}),/Invalid favorites/);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{favorite_badges:['<script>']}),/Invalid favorites/);
 // bronze favorites: up to ten; the order of the Trophy Case sections: the four known names, once each
 assert.equal(JSON.stringify((x=>x.body??x.rows)(plan('users','PATCH',`id=eq.${a}`,{favorite_badges_bronze:['chisel','mallet']}))).includes('"favorite_badges_bronze":["chisel","mallet"]'),true);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{favorite_badges_bronze:Array.from({length:11},(_,i)=>'b'+i)}),/Invalid favorites/);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{favorite_badges_bronze:['no spaces']}),/Invalid favorites/);
 assert.equal(JSON.stringify((x=>x.body??x.rows)(plan('users','PATCH',`id=eq.${a}`,{trophy_order:['special','cells','editor','loyalty']}))).includes('"trophy_order":["special","cells","editor","loyalty"]'),true);
 assert.equal(JSON.stringify((x=>x.body??x.rows)(plan('users','PATCH',`id=eq.${a}`,{trophy_order:['quests','competitions','special','cells','editor','loyalty']}))).includes('"trophy_order":["quests","competitions"'),true);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{trophy_order:['cells','cells']}),/Invalid order/);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{trophy_order:['nope']}),/Invalid order/);
 assert.equal(JSON.stringify((x=>x.body??x.rows)(plan('users','PATCH',`id=eq.${a}`,{dataset_order:['banc','zheng_ca3']}))).includes('"dataset_order":["banc","zheng_ca3"]'),true);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{dataset_order:['banc','banc']}),/Invalid order/);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{dataset_order:['<x>']}),/Invalid order/);
 assert.throws(()=>plan('users','PATCH',`id=eq.${a}`,{trophy_order:'cells'}),/Invalid order/);
});
test('blog: public reads published only; only listed authors write',()=>{
 const author={...user,isBlogAuthor:true};
 assert.equal(plan('blog_posts','GET','status=eq.draft',undefined,anon).query.get('and'),'(status.eq.published)');
 assert.equal(plan('blog_posts','GET','and=(id.gt.0)').query.get('and'),'(status.eq.published)');
 assert.equal(plan('blog_posts','GET','',undefined,author).query.get('and'),null);
 assert.equal(plan('blog_authors','GET').query.get('and'),`(user_id.eq.${a})`);
 assert.equal(plan('blog_authors','GET','',undefined,anon).query.get('and'),'(user_id.is.null)');
 assert.throws(()=>plan('blog_authors','POST','',{user_id:a},{...user,isAdmin:true}),/verified action/);
 const post={slug:'hello-world',title:'Hello',body:'Text',status:'published',author_id:b,author_name:'Someone else',published_at:'2999-01-01T00:00:00Z'};
 assert.throws(()=>plan('blog_posts','POST','',post),/Only blog authors/);
 assert.throws(()=>plan('blog_posts','POST','',post,{...user,isAdmin:true}),/Only blog authors/);
 assert.throws(()=>plan('blog_posts','POST','',post,{...anon,isBlogAuthor:true}),/Sign in/);
 const w=plan('blog_posts','POST','',post,author);
 assert.equal(w.body.author_id,a); assert.equal(w.body.author_name,'Player'); assert.equal(w.body.published_at,user.now);
 const kept=plan('blog_posts','PATCH','id=eq.5',{status:'published',published_at:'2026-09-01T00:00:00.000Z'},author);
 assert.equal(kept.body.published_at,'2026-09-01T00:00:00.000Z'); assert.equal(kept.body.author_id,undefined);
 assert.equal(plan('blog_posts','PATCH','id=eq.5',{status:'draft',published_at:'2026-09-01T00:00:00.000Z'},author).body.published_at,undefined);
 assert.throws(()=>plan('blog_posts','PATCH','',{title:'x'},author),/post id/);
 assert.throws(()=>plan('blog_posts','DELETE','id=gt.0',undefined,author),/post id/);
 assert.throws(()=>plan('blog_posts','POST','',{...post,slug:'Bad Slug'},author),/address/);
 assert.throws(()=>plan('blog_posts','POST','',{...post,title:''},author),/title/);
 assert.throws(()=>plan('blog_posts','POST','',{...post,body:'x'.repeat(100001)},author),/body/);
 assert.throws(()=>plan('blog_posts','POST','',{...post,cover_url:'https://evil.example/x.png'},author),/uploaded/);
 assert.throws(()=>plan('blog_posts','POST','',{...post,cover_url:'https://connectome.quest.evil.example/assets/x.png'},author),/uploaded/);
 assert.equal(plan('blog_posts','POST','',{...post,cover_url:'https://connectome.quest/assets/images/blog/x.webp'},author).body.cover_url,'https://connectome.quest/assets/images/blog/x.webp');
 assert.throws(()=>plan('blog_posts','POST','',{...post,status:'live'},author),/status/);
});
test('a chat reply may point at a message id and nothing else',()=>{
 const p=plan('chat_messages','POST','',{text:'yes!',reply_to:b});
 assert.equal(JSON.stringify(p.body??p.rows).includes(`"reply_to":"${b}"`),true);
 assert.throws(()=>plan('chat_messages','POST','',{text:'yes!',reply_to:'not-an-id'}),/reply to/);
 assert.equal(plan('chat_messages','GET','select=id,text,reply_to',undefined,anon).query.get('select'),'id,text,reply_to');
});
test('a new profile can not arrive with totals',()=>{
 const p=plan('users','POST','',{display_name:'New',total_edits:1000000000,cells_completed:5,current_streak:9,total_annotations:3});
 assert.deepEqual(p.body,{display_name:'New',middleauth_email:'player@example.invalid',cave_user_id:123});
});
test('site texts: anyone reads, only admins save or delete, by key, stamped with who',()=>{
 const admin={...user,isAdmin:true};
 assert.equal(plan('site_texts','GET','key=eq.howto.retina',undefined,anon).query.get('and'),null);
 const body={key:'quest.retina_cilia.steps',body:'1. Claim a cell',updated_by:b,updated_at:'1999-01-01'};
 assert.throws(()=>plan('site_texts','POST','on_conflict=key',body),/Admins only/);
 assert.throws(()=>plan('site_texts','POST','on_conflict=key',body,anon),/Sign in/);
 const p=plan('site_texts','POST','on_conflict=key',body,admin);
 assert.equal(p.body.updated_by,a); assert.equal(p.body.updated_at,user.now); assert.equal(p.body.updated_by_name,'Player');
 assert.throws(()=>plan('site_texts','POST','on_conflict=key',{...body,key:'Bad Key!'},admin),/Invalid text key/);
 assert.throws(()=>plan('site_texts','POST','on_conflict=key',{...body,body:'x'.repeat(20001)},admin),/under 20000/);
 assert.throws(()=>plan('site_texts','PATCH','key=eq.howto.retina',{body:'x'},admin),/whole text/);
 assert.throws(()=>plan('site_texts','DELETE','',undefined,admin),/key is required/);
 assert.equal(plan('site_texts','DELETE','key=eq.howto.retina',undefined,admin).method,'DELETE');
 assert.throws(()=>plan('site_texts','POST','on_conflict=updated_by',body,admin),/conflict target/);
});

test('tutorial step timings: players add their own, admins read', () => {
  const row = {tutorial: 13, step: 0, box: 'Can you finish this cell?', item: 'abc', seconds: 42, left_by: 'next', help: 1, build: 'deadbee', run: 'r1', user_id: b};
  const p = plan('tutorial_step_events', 'POST', '', [row]);
  assert.equal(p.body[0].user_id, a);
  assert.equal(p.body[0].seconds, 42);
  assert.throws(() => plan('tutorial_step_events', 'POST', '', [{...row, left_by: 'teleport'}]), /left_by/);
  assert.throws(() => plan('tutorial_step_events', 'POST', '', [{...row, seconds: 99999}]), /seconds/);
  assert.throws(() => plan('tutorial_step_events', 'PATCH', 'id=eq.1', {seconds: 1}), /append only/);
  assert.throws(() => plan('tutorial_step_events', 'GET', 'select=*'), /Admins only/);
  assert.throws(() => plan('tutorial_step_stats', 'GET', 'select=*'), /Admins only/);
  assert.equal(plan('tutorial_step_stats', 'GET', 'select=*', undefined, {...user, isAdmin: true}).table, 'tutorial_step_stats');
  assert.throws(() => plan('tutorial_step_stats', 'POST', '', {n: 1}), /verified action/);
});
test('the Access page views are for admins only, and a player\'s latest edits are read one player at a time', () => {
  const admin = { ...user, isAdmin: true };
  for (const t of ['access_hub_people', 'access_hub_activity', 'access_hub_recent_edits', 'access_hub_player_datasets', 'access_hub_tutorials', 'team_time_days']) {
    assert.throws(() => plan(t, 'GET', 'select=*'), /Admins only/);
    assert.throws(() => plan(t, 'GET', 'select=*', undefined, anon), /Admins only|Sign in/);
  }
  const p = plan('access_hub_recent_edits', 'GET', `select=at,dataset,operation,success&user_id=eq.${b}&order=at.desc&limit=10`, undefined, admin);
  assert.equal(p.query.get('user_id'), `eq.${b}`);
  assert.throws(() => plan('access_hub_recent_edits', 'GET', 'select=metadata', undefined, admin), /Unsupported projection/);
  assert.throws(() => plan('access_hub_people', 'GET', 'select=last_chat_at', undefined, admin), /Unsupported projection/);
  assert.throws(() => plan('access_hub_people', 'GET', 'select=email&limit=5000', undefined, admin), /Invalid limit/);
});

test('a researcher from the labs posts in chat as researcher (a gold name), without admin powers', () => {
  const { RESEARCHERS } = require('./community-data');
  const jan = { ...user, me: { ...user.me, id: [...RESEARCHERS][0] }, production: true, isAdmin: false };
  assert.equal(authorizeData({ table: 'chat_messages', method: 'POST', query: '', body: { text: 'hi', rank: 'admin' } }, jan).body.rank, 'researcher');
  assert.throws(() => authorizeData({ table: 'chat_messages', method: 'POST', query: '', body: { text: 'hi', notification_id: 5 } }, jan), /admin/);
});
test('site issues can carry a screen recording uploaded through Pyr, nothing else',()=>{
 const ok='https://javthknksdcrlhiaaptj.supabase.co/storage/v1/object/public/admin-uploads/help-videos/0123456789abcdef01234567/11111111-2222-4333-8444-555555555555.webm';
 assert.equal(plan('site_issues','POST','',{category:'Bug',message:'m',video_url:ok}).body.video_url,ok);
 assert.throws(()=>plan('site_issues','POST','',{category:'Bug',message:'m',video_url:'https://evil.example/x.webm'}),/uploaded through Pyr/);
 assert.throws(()=>plan('site_issues','POST','',{category:'Bug',message:'m',video_url:ok.replace('help-videos','help-screenshots')}),/uploaded through Pyr/);
 assert.equal(plan('site_issues','POST','',{category:'Bug',message:'m',video_expired_at:'2026-01-01'}).body.video_expired_at,undefined);
});
