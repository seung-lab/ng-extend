// node --test scripts/weekly-quests.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { countQuestWeek, topQuesters, sheetDay, questCounts } from './weekly-quests.mjs';

const rows = [
  { annotator: 'Celia D', status: 'Cilium annotated', quest_date: '11/2/2026' },            // Monday
  { annotator: 'celia d', status: 'No cilium (BB & DC clear)', quest_date: '11/8/2026' },   // Sunday, same player
  { annotator: 'Celia D', status: 'Need help', quest_date: '11/3/2026' },                  // does not count
  { annotator: 'Marissa Pratt', status: 'Cilium annotated (fixation artifact)', quest_date: '11/4/2026' },
  { annotator: 'Marissa Pratt', status: 'Cilium annotated', quest_date: '11/9/2026' },      // next week
  { annotator: 'Lab Person', status: 'No cilium', quest_date: '11/1/2026' },                // last week
  { annotator: 'Lab Person', status: 'Need help: One centriole missing', quest_date: '11/5/2026' },
  { annotator: '', status: 'Cilium annotated', quest_date: '11/5/2026' },                   // no name
  { annotator: 'Nobody', status: 'Cilium annotated', quest_date: '' },                      // no date
];

test('the rule matches the leaderboard and profile', () => {
  assert.equal(questCounts('Cilium annotated'), true);
  assert.equal(questCounts('No cilium (one centriole)'), true);
  assert.equal(questCounts('Need help: One centriole missing'), false);
  assert.equal(questCounts('Skipped (low quality)'), true);
  assert.equal(sheetDay('11/2/2026'), '2026-11-02');
  assert.equal(sheetDay('2026-11-02'), null);
});

test('counts the Monday to Sunday week, by name, most first', () => {
  assert.deepEqual(countQuestWeek(rows, '2026-11-02').map(r => [r.name, r.count]), [['Celia D', 2], ['Marissa Pratt', 1]]);
  assert.deepEqual(countQuestWeek(rows, '2026-10-26').map(r => [r.name, r.count]), [['Lab Person', 1]]);
});

let glia = [];
test('glia answers count one each, on the Eastern day, added to the same player', async () => {
  const get = async (path) => {
    if (path.startsWith('ew_quest_sheet_rows')) return rows;
    if (path.startsWith('muller_glia_answers')) return [
      { user_id: 'u-celia', answered_at: '2026-11-04T15:00:00Z' },
      { user_id: 'u-glia', answered_at: '2026-11-02T04:30:00Z' },   // still Sunday in New York: last week
      { user_id: 'u-glia', answered_at: '2026-11-09T04:30:00Z' },   // Sunday 11:30 pm in New York: this week
    ];
    if (path.startsWith('users?select=id,display_name,username&id=in.')) return [{ id: 'u-glia', display_name: 'Glia Fan', username: 'gliafan' }];
    if (path.includes('display_name=in.')) return [{ id: 'u-celia', display_name: 'Celia D', username: 'celiad' }];
    return [];
  };
  assert.deepEqual(await topQuesters(get, '2026-11-02'), [
    { user_id: 'u-celia', name: 'Celia D', count: 3 },
    { user_id: 'u-glia', name: 'Glia Fan', count: 1 },
    { user_id: 'sheet:marissapratt', name: 'Marissa Pratt', count: 1 },
  ]);
});

test('matches names to players; an unknown name keeps a stand in id', async () => {
  const get = async (path) => {
    if (path.startsWith('ew_quest_sheet_rows')) return rows;
    if (path.startsWith('muller_glia_answers')) return glia;
    if (path.startsWith('users?select=id,display_name,username&id=in.')) return [{ id: 'u-glia', display_name: 'Glia Fan', username: 'gliafan' }];
    if (path.includes('display_name=in.')) return [{ id: 'u-celia', display_name: 'Celia D', username: 'celiad' }];
    return [];
  };
  const top = await topQuesters(get, '2026-11-02');
  assert.deepEqual(top, [
    { user_id: 'u-celia', name: 'Celia D', count: 2 },
    { user_id: 'sheet:marissapratt', name: 'Marissa Pratt', count: 1 },
  ]);
});
