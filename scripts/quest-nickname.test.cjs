// Cilia Quest nicknames: no two cells share one. node scripts/quest-nickname.test.cjs
const ts = require('typescript'), fs = require('fs'), path = require('path');
const m = { exports: {} };
new Function('exports', ts.transpile(fs.readFileSync(path.join(__dirname, '../src/util/quest_nickname.ts'), 'utf8') + '\nexport const W=[FIRST,SECOND];', { module: 1 }))(m.exports);
const { questNickname, questNumber, W } = m.exports;
let bad = 0; const check = (n, ok) => { console.log(ok ? 'PASS' : 'FAIL', n); if (!ok) bad++; };
check('256 first words and 512 second words, none twice', W[0].length === 256 && W[1].length === 512 && new Set([...W[0], ...W[1]]).size === 768);
const seen = new Set(), nums = new Set(); let n = 0;
for (const [l, max, s] of [['A', 2048, ''], ['B', 2048, ''], ['C', 2048, ''], ['D', 2048, ''], ['E', 8192, ''], ['G', 8192, ''], ['H', 16384, ''], ['F', 32768, ''], ['F', 16384, 'a'], ['G', 8192, 'a'], ['E', 8192, 'a'], ['H', 8192, 'a'], ['A', 2048, 'a'], ['B', 2048, 'a'], ['C', 2048, 'a'], ['D', 2048, 'a']])
  for (let i = 0; i < max; i++) { n++; seen.add(questNickname(l + i + s)); nums.add(questNumber(l + i + s)); }
check(`${n} indices, ${seen.size} nicknames`, n === 122880 && seen.size === n && nums.size === n);
check('the longest is ' + Math.max(...[...seen].map(x => x.length)) + ' letters', [...seen].every(x => x.length <= 28));
process.exit(bad ? 1 : 0);
