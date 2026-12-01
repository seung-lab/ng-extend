const crypto=require('node:crypto');
const error=(status,message)=>{throw Object.assign(new Error(message),{status});};
// Files on a To do card (Ames 2026-11-09: "can you let me attach a file?").
// Any file up to 7 MB, admins only, in their own bucket (admin-files, which
// takes any type). Types a browser would run or draw (HTML, SVG, scripts) are
// stored as plain bytes, so opening one downloads it instead.
const FILE_MAX_MB=7;
const FILE_TYPES=new Set(['application/pdf','image/png','image/jpeg','image/gif','image/webp','text/plain','text/csv','application/json','application/zip',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation','application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint',
 'video/mp4','video/quicktime','audio/mpeg','audio/wav']);
function fileName(name){
 const n=String(name||'').normalize('NFKD').replace(/[^\w.\- ]+/g,'').replace(/\s+/g,'_').replace(/^[.\-_]+/,'').slice(-80);
 return n||'file';
}
function prepareFileUpload(input, who, isAdmin) {
 if(!who)error(401,'Sign in first.');
 if(!isAdmin)error(403,'Admins only.');
 if(typeof input.data!=='string'||input.data.length>Math.ceil(FILE_MAX_MB*1024*1024/3)*4+8||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.data))error(400,'Invalid file data.');
 const bytes=Buffer.from(input.data,'base64');
 if(!bytes.length)error(400,'That file is empty.');
 if(bytes.length>FILE_MAX_MB*1024*1024)error(413,`Files must be under ${FILE_MAX_MB} MB.`);
 const contentType=FILE_TYPES.has(input.contentType)?input.contentType:'application/octet-stream';
 const owner=crypto.createHash('sha256').update(who.email).digest('hex').slice(0,24);
 return {bytes,contentType,bucket:'admin-files',path:`todo-files/${owner}/${crypto.randomUUID()}/${fileName(input.name)}`};
}
// Short screen recordings on bug reports (report 644, Ames 2026-11-30). Any
// signed in player, like screenshots. The app records about 20 seconds at
// 1 Mbps (2 to 3 MB); 6 MB leaves room. WebM (Chrome, Firefox, Edge) or MP4
// (Safari), checked by their first bytes. Deleted after 7 days by
// scripts/cleanup-screenshots.mjs (cleanReportVideos).
const VIDEO_MAX_MB=6;
function prepareVideoUpload(input, who) {
 if(typeof input.data!=='string'||input.data.length>Math.ceil(VIDEO_MAX_MB*1024*1024/3)*4+8||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.data))error(400,'Invalid video data.');
 const bytes=Buffer.from(input.data,'base64');
 if(!bytes.length)error(400,'That video is empty.');
 if(bytes.length>VIDEO_MAX_MB*1024*1024)error(413,`Videos must be under ${VIDEO_MAX_MB} MB.`);
 const webm=bytes.length>4&&bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3;
 const mp4=bytes.length>12&&bytes.toString('ascii',4,8)==='ftyp';
 const detected=webm?['video/webm','webm']:mp4?['video/mp4','mp4']:null;
 if(!detected||input.contentType!==detected[0])error(400,'Video bytes do not match a supported video format.');
 const owner=crypto.createHash('sha256').update(who.email).digest('hex').slice(0,24);
 return {bytes,contentType:detected[0],path:`help-videos/${owner}/${crypto.randomUUID()}.${detected[1]}`};
}
function prepareUpload(input, who, isAdmin, isBlogAuthor) {
 if(!who)error(401,'Sign in first.');
 if(input.kind==='todo-file')return prepareFileUpload(input,who,isAdmin);
 if(input.kind==='help-video')return prepareVideoUpload(input,who);
 if(!['help','notifications','badges','blog','reply','todo','instructions'].includes(input.kind))error(400,'Invalid upload kind.');
 if(input.kind==='blog'){if(!isBlogAuthor)error(403,'Only blog authors can add images to posts.');}
 else if(input.kind!=='help'&&!isAdmin)error(403,'Admins only.');
 if(typeof input.data!=='string'||input.data.length>12*1024*1024||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.data))error(400,'Invalid image data.');
 const bytes=Buffer.from(input.data,'base64');
 // Notification and badge images: 3 MB (Ames 2026-09-30). Player screenshots
 // keep 8 MB: a full-screen PNG on a large display can pass 3 MB.
 const maxMB=input.kind==='help'?8:3;
 if(!bytes.length||bytes.length>maxMB*1024*1024)error(413,`Images must be under ${maxMB} MB.`);
 const png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const gif=['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));
 const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 const detected=png?['image/png','png']:jpeg?['image/jpeg','jpg']:gif?['image/gif','gif']:webp?['image/webp','webp']:null;
 if(!detected||input.contentType!==detected[0])error(400,'Image bytes do not match a supported image format.');
 const owner=crypto.createHash('sha256').update(who.email).digest('hex').slice(0,24);
 // Images in replies to submitters (Ames 2026-10-20): admins only, in their
 // own folder, deleted after 7 days by scripts/cleanup-screenshots.mjs.
 // To do board images (Ames 2026-10-21): admins only, deleted 7 days after
 // their card is Done (Ames 2026-11-09), by cleanTodoImages.
 // Pictures in in-game instructions (Ames 2026-11-06, Add image): admins only, kept.
 const prefix=input.kind==='help'?'help-screenshots':input.kind==='reply'?'reply-images':input.kind==='todo'?'todo-images':input.kind;
 return {bytes,contentType:detected[0],path:`${prefix}/${owner}/${crypto.randomUUID()}.${detected[1]}`};
}
module.exports={prepareUpload,fileName,FILE_MAX_MB,VIDEO_MAX_MB};
