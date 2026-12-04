import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadWeeks, saveWeek, saveWeeks } from '../src/db.js';

const dir = await mkdtemp(join(tmpdir(), 'dwb-db-'));
after(() => rm(dir, { recursive: true, force: true }));

const movies = (prefix) => Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, id: `${prefix}${i}`, title: `电影${i}` }));
const week = (date, prefix = '1') => ({ date, source: 'chart', fetchedAt: '2026-12-05T02:00:00Z', movies: movies(prefix) });

test('saves weeks into year files, sorted, replacing the same date', async () => {
  await saveWeek(week('2026-12-04'), dir);
  await saveWeek(week('2026-11-27'), dir);
  await saveWeek(week('2025-12-26'), dir);
  await saveWeek(week('2026-12-04', '2'), dir); // replaces the first one

  const weeks = await loadWeeks(dir);
  assert.deepEqual(weeks.map((w) => w.date), ['2025-12-26', '2026-11-27', '2026-12-04']);
  assert.equal(weeks[2].movies[0].id, '20');

  const doc = JSON.parse(await readFile(join(dir, '2026.json'), 'utf8'));
  assert.equal(doc.year, 2026);
  assert.equal(doc.weeks.length, 2);
});

test('file format: fixed key order, one movie per line', async () => {
  await saveWeek({ ...week('2024-01-05'), snapshot: 'https://web.archive.org/web/1/x', source: 'wayback' }, dir);
  const text = await readFile(join(dir, '2024.json'), 'utf8');
  assert.match(text, /"date": "2024-01-05",\n {6}"source": "wayback",\n {6}"snapshot": "[^"]+",\n {6}"fetchedAt"/);
  assert.match(text, /\n {8}\{ "rank": 1, "id": "10", "title": "电影0" \},\n/);
  assert.ok(text.endsWith('}\n'));
});

test('saveWeeks writes several weeks and years at once', async () => {
  const sub = join(dir, 'many');
  await saveWeeks([week('2023-01-06'), week('2022-12-30'), week('2023-01-13')], sub);
  await saveWeeks([week('2023-01-06', '3')], sub);
  const weeks = await loadWeeks(sub);
  assert.deepEqual(weeks.map((w) => w.date), ['2022-12-30', '2023-01-06', '2023-01-13']);
  assert.equal(weeks[1].movies[0].id, '30');
});

test('loadWeeks on a missing folder gives an empty list', async () => {
  assert.deepEqual(await loadWeeks(join(dir, 'missing')), []);
});
