import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchChart } from '../src/sources.js';

const movies = Array.from({ length: 10 }, (_, i) => ({ rank: 10 - i, id: String(1000 + i), title: `M${i}` }));
const ok = (name, date, live = true) => ({ name, live, fetch: async () => ({ date, movies }) });
const broken = (name, message) => ({ name, live: true, fetch: async () => { throw new Error(message); } });

test('uses the first source that works, and sorts by rank', async () => {
  const { status, result, attempts } = await fetchChart({
    sources: [broken('a', 'HTTP 403'), ok('b', '2026-12-04'), ok('c', '2026-12-04')],
    today: '2026-12-05',
  });
  assert.equal(status, 'found');
  assert.equal(result.source, 'b');
  assert.equal(result.date, '2026-12-04');
  assert.deepEqual(result.movies.map((m) => m.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(attempts.map((a) => [a.source, a.ok, a.error]), [['a', false, 'HTTP 403'], ['b', true, undefined]]);
});

test('an old chart from a live source means "stale"', async () => {
  const { status, attempts } = await fetchChart({
    sources: [ok('a', '2026-11-27'), broken('b', 'timed out')],
    today: '2026-12-05',
    isNew: (date) => date > '2026-11-27',
  });
  assert.equal(status, 'stale');
  assert.equal(attempts[0].stale, true);
  assert.equal(attempts[0].date, '2026-11-27');
});

test('an old Wayback snapshot alone is a failure, not "stale"', async () => {
  const { status } = await fetchChart({
    sources: [broken('a', 'HTTP 403'), ok('wayback', '2026-11-27', false)],
    today: '2026-12-05',
    isNew: (date) => date > '2026-11-27',
  });
  assert.equal(status, 'failed');
});

test('a later source can still have the new chart', async () => {
  const { status, result } = await fetchChart({
    sources: [ok('a', '2026-11-27'), ok('b', '2026-12-04')],
    today: '2026-12-05',
    isNew: (date) => date > '2026-11-27',
  });
  assert.equal(status, 'found');
  assert.equal(result.source, 'b');
});

test('bad data, a missing date or a future date move on to the next source', async () => {
  const { status, attempts } = await fetchChart({
    sources: [
      { name: 'short', fetch: async () => ({ date: '2026-12-04', movies: movies.slice(1) }) },
      { name: 'nodate', fetch: async () => ({ date: null, movies }) },
      { name: 'future', fetch: async () => ({ date: '2026-12-11', movies }) },
    ],
    today: '2026-12-05',
  });
  assert.equal(status, 'failed');
  assert.match(attempts[0].error, /expected 10/);
  assert.match(attempts[1].error, /date not found/);
  assert.match(attempts[2].error, /future/);
});

test('keeps the Wayback snapshot link', async () => {
  const snapshot = 'https://web.archive.org/web/20261205000000/https://movie.douban.com/chart';
  const { result } = await fetchChart({
    sources: [{ name: 'wayback', fetch: async () => ({ date: '2026-12-04', movies, snapshot }) }],
    today: '2026-12-05',
  });
  assert.equal(result.snapshot, snapshot);
});
