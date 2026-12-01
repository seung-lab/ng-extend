// supabase-cilia-quest-v2.sql on an in-memory PostgreSQL. Synthetic rows only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const NEW=read('supabase-cilia-quest-v2.sql');
const OLD=read('supabase-holidays-2026.sql').match(/CREATE OR REPLACE FUNCTION public\.ew_quest_board[\s\S]*?\$function\$;/)[0];
test('the board counts Cilia Quest 2 and leaves every other count as it was',async()=>{
  const db=new PGlite();
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
    CREATE TABLE ew_quest_sheet_rows(quest text,segment_id text,annotator text NOT NULL DEFAULT '',status text NOT NULL DEFAULT '',quest_date text NOT NULL DEFAULT '',updated_at timestamptz DEFAULT now(),PRIMARY KEY(quest,segment_id));
    ALTER TABLE ew_quest_sheet_rows ENABLE ROW LEVEL SECURITY;
    CREATE TABLE users(id int PRIMARY KEY,display_name text,username text);
    CREATE TABLE muller_glia_answers(user_id int,answered_at timestamptz);
    INSERT INTO users VALUES(1,'Pat Player','pat'); INSERT INTO muller_glia_answers VALUES(1,'2026-11-20');
    INSERT INTO ew_quest_sheet_rows(quest,segment_id,annotator,status,quest_date) VALUES
     ('retina_cilia','1','Pat Player','Cilium annotated','11/28/2026'),('retina_cilia','2','Ann','No cilium','11/20/2026'),('retina_cilia','3','Ann','Need help','11/20/2026');`);
  await db.exec(OLD);
  await db.exec('REVOKE ALL ON FUNCTION ew_quest_board(text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION ew_quest_board(text) TO anon;');
  const board=async q=>(await db.query('SELECT * FROM ew_quest_board($1) ORDER BY name',[q])).rows;
  const before={cilia:await board('retina_cilia'),glia:await board('retina_muller_glia'),all:await board('all')};
  await db.exec(NEW); await db.exec(NEW);
  assert.deepEqual({cilia:await board('retina_cilia'),glia:await board('retina_muller_glia'),all:await board('all')},before);
  await db.exec(`INSERT INTO ew_quest_sheet_rows(quest,segment_id,annotator,status,quest_date) VALUES
    ('retina_cilia_v2','1','patplayer','No cilium',to_char(now() AT TIME ZONE 'America/New_York','FMMM/FMDD/YYYY')),('retina_cilia_v2','9','Ann','Need help','12/1/2026'),('other','9','Ann','No cilium','12/1/2026');`);
  await db.exec('SET ROLE anon');
  assert.deepEqual(await board('retina_cilia'),before.cilia);
  assert.deepEqual(await board('retina_cilia_v2'),[{name:'patplayer',today:1,week:1,alltime:1}]);
  const pat=(await board('all')).find(r=>/pat/i.test(r.name));
  assert.equal(pat.alltime,before.all.find(r=>/pat/i.test(r.name)).alltime+1);
  assert.equal(pat.today,1);
  await assert.rejects(()=>db.query('SELECT * FROM ew_quest_sheet_rows'));
});
