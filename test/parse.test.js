import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkMovies, decodeEntities, normalizeMovies, parseRexxar, parseWeeklyHtml } from '../src/parse.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const IDS_2026_11_27 = [
  '37215318', '38643086', '36847425', '37168181', '37383586',
  '37148241', '38586131', '36618556', '37305697', '35954702',
];

test('chart page (2026): date, ranks, ids, titles and changes', () => {
  const { date, movies } = parseWeeklyHtml(fixture('chart-2026-11-27.html'), '2026-12-03');
  assert.equal(date, '2026-11-27');
  assert.deepEqual(movies.map((m) => m.id), IDS_2026_11_27);
  assert.deepEqual(movies[0], { rank: 1, id: '37215318', title: '黑球', change: 1 });
  assert.deepEqual(movies[2], { rank: 3, id: '36847425', title: '可能的爱', change: -2 });
  assert.equal(movies[8].title, '蚊子杯：最后一役');
  checkMovies(movies);
});

test('chart page (2016 Wayback): "本周口碑榜" and a date range', () => {
  const { date, movies } = parseWeeklyHtml(fixture('chart-2016-07-22.html'), '2016-07-22');
  assert.equal(date, '2016-07-22');
  assert.deepEqual(movies[0], { rank: 1, id: '26614893', title: '完美陌生人', change: 1 });
  assert.deepEqual(movies[2], { rank: 3, id: '25855071', title: '初恋这首情歌', change: -2 });
  checkMovies(movies);
});

test('homepage box: same movies, no date, no changes', () => {
  const { date, movies } = parseWeeklyHtml(fixture('home-2026-11-27.html'), '2026-12-03');
  assert.equal(date, null);
  assert.deepEqual(movies.map((m) => m.id), IDS_2026_11_27);
  assert.equal(movies[0].change, undefined);
  checkMovies(movies);
});

test('rexxar API: same data as the chart page', () => {
  const rexxar = parseRexxar(JSON.parse(fixture('rexxar-2026-11-27.json')));
  const page = parseWeeklyHtml(fixture('chart-2026-11-27.html'), '2026-12-03');
  assert.equal(rexxar.date, '2026-11-27');
  assert.deepEqual(normalizeMovies(rexxar.movies), normalizeMovies(page.movies));
});

test('rexxar: trend_equal gives 0, unknown trend gives no change', () => {
  const { movies } = parseRexxar({
    subject_collection: { updated_at: '2026-12-04 16:30:00' },
    subject_collection_items: [
      { id: '1', title: 'A', rank: 1, trend_equal: true, rank_value_changed: 0 },
      { id: '2', title: 'B', rank: 2 },
    ],
  });
  assert.deepEqual(movies, [
    { rank: 1, id: '1', title: 'A', change: 0 },
    { rank: 2, id: '2', title: 'B' },
  ]);
});

test('"stay" class, entities and other markup', () => {
  const page = `<h2>一周口碑榜 <span>1月2日 更新</span></h2><ul>
    <li><div class="no">1</div><a href='/subject/123/'>Tom &amp; Jerry &#38; &#x4E00;</a><div class="stay"></div></li>
    <li><div class="no">2</div><div class="download"></div><a href="https://movie.douban.com/subject/456/">B</a></li>
  </ul>`;
  const { date, movies } = parseWeeklyHtml(page, '2027-01-03');
  assert.equal(date, '2027-01-02');
  assert.deepEqual(movies, [
    { rank: 1, id: '123', title: 'Tom & Jerry & 一', change: 0 },
    { rank: 2, id: '456', title: 'B' },
  ]);
});

test('a page without the chart throws', () => {
  assert.throws(() => parseWeeklyHtml('<html><h2>北美票房榜</h2></html>'), /not found/);
});

test('decodeEntities', () => {
  assert.equal(decodeEntities('&lt;&gt;&quot;&#39;&nbsp;&raquo;&unknown;'), '<>"\' »&unknown;');
});

test('checkMovies rejects bad lists', () => {
  const ten = IDS_2026_11_27.map((id, i) => ({ rank: i + 1, id, title: `T${i}` }));
  checkMovies(ten);
  assert.throws(() => checkMovies(ten.slice(0, 9)), /expected 10/);
  assert.throws(() => checkMovies(ten.map((m, i) => (i === 3 ? { ...m, rank: 5 } : m))), /rank/);
  assert.throws(() => checkMovies(ten.map((m, i) => (i === 3 ? { ...m, id: 'abc' } : m))), /bad id/);
  assert.throws(() => checkMovies(ten.map((m, i) => (i === 3 ? { ...m, title: ' ' } : m))), /empty title/);
  assert.throws(() => checkMovies(ten.map((m, i) => (i === 3 ? { ...m, id: ten[0].id } : m))), /duplicate/);
  assert.throws(() => checkMovies(ten.map((m, i) => (i === 3 ? { ...m, change: 1.5 } : m))), /bad change/);
});
