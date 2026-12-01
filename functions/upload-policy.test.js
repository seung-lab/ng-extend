const {test}=require('node:test'),assert=require('node:assert/strict');
const {prepareUpload}=require('./upload-policy');
const who={email:'player@example.invalid'};
test('a To do file: admins only, any type, risky types stored as plain bytes, 7 MB', () => {
 const who={email:'ames@x.org'}, data=Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
 assert.throws(()=>prepareUpload({kind:'todo-file',data,contentType:'text/html',name:'a.html'},who,false),/Admins only/);
 const html=prepareUpload({kind:'todo-file',data,contentType:'text/html',name:'Email draft (v2).html'},who,true);
 assert.equal(html.contentType,'application/octet-stream');
 assert.equal(html.bucket,'admin-files');
 assert.match(html.path,/^todo-files\/[0-9a-f]{24}\/[0-9a-f-]{36}\/Email_draft_v2.html$/);
 const pdf=prepareUpload({kind:'todo-file',data,contentType:'application/pdf',name:'../../x.pdf'},who,true);
 assert.equal(pdf.contentType,'application/pdf');
 assert.match(pdf.path,/\/x\.pdf$/);
 const big=Buffer.alloc(7*1024*1024+1).toString('base64');
 assert.throws(()=>prepareUpload({kind:'todo-file',data:big,contentType:'application/pdf',name:'b.pdf'},who,true),/(under 7|Invalid file)/);
});

const image={kind:'help',contentType:'image/png',data:Buffer.from('89504e470d0a1a0a00000000','hex').toString('base64')};
test('public and player uploads cannot overwrite official assets',()=>{
 assert.throws(()=>prepareUpload(image,null,false),/Sign in/);
 assert.throws(()=>prepareUpload({...image,kind:'badges'},who,false),/Admins only/);
 const first=prepareUpload({...image,path:'../../badges/official.png',upsert:true},who,false);
 const second=prepareUpload(image,who,false);
 assert.match(first.path,/^help-screenshots\/[a-f0-9]{24}\/[a-f0-9-]+\.png$/);
 assert.notEqual(first.path,second.path);
});
test('SVG, MIME lies, unsupported formats and oversized uploads are rejected',()=>{
 assert.throws(()=>prepareUpload({...image,data:Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')},who,false),/bytes/);
 assert.throws(()=>prepareUpload({...image,contentType:'text/html'},who,false),/format/);
 assert.throws(()=>prepareUpload({...image,data:Buffer.alloc(8*1024*1024+1).toString('base64')},who,false),/under 8/);
});
test('notification and badge images are capped at 3 MB; player screenshots at 8 MB',()=>{
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(3*1024*1024)]).toString('base64');
 assert.throws(()=>prepareUpload({...image,kind:'notifications',data:png},who,true),/under 3/);
 assert.throws(()=>prepareUpload({...image,kind:'badges',data:png},who,true),/under 3/);
 assert.equal(prepareUpload({...image,kind:'help',data:png},who,false).contentType,'image/png');
});
test('reply images: admins only, in their own folder that the 7 day cleanup empties',()=>{
 assert.throws(()=>prepareUpload({...image,kind:'reply'},who,false),/Admins only/);
 assert.match(prepareUpload({...image,kind:'reply'},who,true).path,/^reply-images\/[a-f0-9]{24}\/[a-f0-9-]+\.png$/);
});
test('To do board images: admins only, in their own folder',()=>{
 assert.throws(()=>prepareUpload({...image,kind:'todo'},who,false),/Admins only/);
 assert.match(prepareUpload({...image,kind:'todo'},who,true).path,/^todo-images\//);
 assert.throws(()=>prepareUpload({...image,kind:'instructions'},who,false),/Admins only/);
 assert.match(prepareUpload({...image,kind:'instructions'},who,true).path,/^instructions\//);
});
test('bug report videos: any signed in player, WebM or MP4 by their bytes, 6 MB, in help-videos',()=>{
 const webm=Buffer.concat([Buffer.from('1a45dfa3','hex'),Buffer.alloc(64)]).toString('base64');
 const mp4=Buffer.concat([Buffer.from('00000018','hex'),Buffer.from('ftypisom'),Buffer.alloc(64)]).toString('base64');
 assert.throws(()=>prepareUpload({kind:'help-video',data:webm,contentType:'video/webm'},null,false),/Sign in/);
 const v=prepareUpload({kind:'help-video',data:webm,contentType:'video/webm',path:'../x'},who,false);
 assert.equal(v.contentType,'video/webm');
 assert.match(v.path,/^help-videos\/[a-f0-9]{24}\/[a-f0-9-]+\.webm$/);
 assert.match(prepareUpload({kind:'help-video',data:mp4,contentType:'video/mp4'},who,false).path,/\.mp4$/);
 assert.throws(()=>prepareUpload({kind:'help-video',data:webm,contentType:'video/mp4'},who,false),/do not match/);
 assert.throws(()=>prepareUpload({kind:'help-video',data:image.data,contentType:'video/webm'},who,false),/do not match/);
 assert.throws(()=>prepareUpload({kind:'help-video',data:Buffer.concat([Buffer.from('1a45dfa3','hex'),Buffer.alloc(6*1024*1024)]).toString('base64'),contentType:'video/webm'},who,false),/(under 6|Invalid video)/);
});
