import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeMismatches, decideWeeks, homeCandidates, possibleWeeks, snapshotTime } from '../src/backfill.js';

// Wayback timestamps are UTC. Beijing is UTC+8. 2026-11-27 is a Friday.
const list = (p) => Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, id: `${p}${i}`, title: `电影${p}${i}` }));
const home = (ts, p) => ({ ts, url: 'https://movie.douban.com/', page: 'home', date: null, movies: list(p) });
const chart = (ts, p, date, movies = list(p)) => ({ ts, url: 'https://movie.douban.com/chart', page: 'chart', date, movies });
const SAT = '20261128020000'; // Sat 11-28 10:00 Beijing
const WED = '20261202020000'; // Wed 12-02 10:00
const FRI_NOON = '20261127040000'; // Fri 11-27 12:00
const LAST_SAT = '20261121020000'; // Sat 11-21 10:00

test('snapshotTime is Beijing time', () => {
  assert.equal(snapshotTime('20261128061753'), '2026-11-28 14:17');
});

test('possibleWeeks uses the Beijing time of the snapshot', () => {
  assert.deepEqual(possibleWeeks(SAT), ['2026-11-27']);
  assert.deepEqual(possibleWeeks('20261203150000'), ['2026-11-27']); // Thu 23:00
  assert.deepEqual(possibleWeeks('20261203210000'), ['2026-11-27']); // Fri 05:00: not updated yet
  assert.deepEqual(possibleWeeks('20261204040000'), ['2026-11-27', '2026-12-04']); // Fri 12:00
  assert.deepEqual(possibleWeeks('20261204153000'), ['2026-11-27', '2026-12-04']); // Fri 23:30
  assert.deepEqual(possibleWeeks('20261204160000'), ['2026-12-04']); // Sat 00:00
});

test('homeCandidates: latest and earliest of the week first; Friday ones only when needed', () => {
  const captures = [FRI_NOON, SAT, '20261130020000', WED].map((ts) => ({ ts, url: 'x' }));
  assert.deepEqual(homeCandidates(captures, '2026-11-27').map((c) => c.ts), [WED, SAT, '20261130020000']);
  assert.deepEqual(homeCandidates(captures, '2026-11-20').map((c) => c.ts), [FRI_NOON]);
  assert.deepEqual(homeCandidates(captures, '2026-11-13'), []);
});

test('a dated page, and two homepage snapshots that agree', () => {
  const { weeks, notes } = decideWeeks([chart(LAST_SAT, '1', '2026-11-20'), home(SAT, '2'), home(WED, '2')], []);
  assert.deepEqual(weeks.map((w) => [w.date, w.how, w.count, w.snapshot.ts]), [
    ['2026-11-20', 'date', 1, LAST_SAT],
    ['2026-11-27', 'time', 2, WED],
  ]);
  assert.deepEqual(notes, []);
});

test('saved weeks are not returned; a snapshot that differs from them is noted', () => {
  const { weeks, notes } = decideWeeks([home(SAT, '9')], [{ date: '2026-11-27', movies: list('2') }]);
  assert.deepEqual(weeks, []);
  assert.match(notes[0], /^2026-11-27: home 2026-11-28 10:00 shows a different list/);
});

test('snapshots of one week that disagree: the week is skipped', () => {
  const { weeks, notes } = decideWeeks([home(SAT, '2'), home(WED, '3')], []);
  assert.deepEqual(weeks, []);
  assert.match(notes[0], /^2026-11-27: snapshots show different lists/);
});

test('a snapshot taken before a late update is dropped', () => {
  const { weeks } = decideWeeks([home(LAST_SAT, '1'), home(SAT, '1'), home(WED, '2')], []);
  assert.deepEqual(weeks.map((w) => [w.date, w.movies[0].id, w.count]), [
    ['2026-11-20', '10', 1],
    ['2026-11-27', '20', 1],
  ]);
});

test('a homepage week with the same list as the week before is skipped', () => {
  const { weeks, notes } = decideWeeks([home(LAST_SAT, '1'), home(SAT, '1')], []);
  assert.deepEqual(weeks.map((w) => w.date), ['2026-11-20']);
  assert.match(notes[0], /^2026-11-27: same list as 2026-11-20/);
});

test('a Friday snapshot is used when the other week it may show is known', () => {
  // On Fri 11-27 at noon the homepage shows 11-20 or 11-27. 11-27 is known and different, so it is 11-20.
  const { weeks } = decideWeeks([home(FRI_NOON, '1'), home(SAT, '2')], []);
  assert.deepEqual(weeks.map((w) => [w.date, w.how]), [['2026-11-20', 'friday'], ['2026-11-27', 'time']]);
  // Neither week known: not used.
  assert.deepEqual(decideWeeks([home(FRI_NOON, '1')], []).weeks, []);
  // It shows the known week: nothing new.
  assert.deepEqual(decideWeeks([home(FRI_NOON, '2')], [{ date: '2026-11-27', movies: list('2') }]).weeks, []);
});

test('changeMismatches: rank changes must fit the week before', () => {
  const before = list('1'); // ids 10 … 19
  const after = [
    { rank: 1, id: '11', title: 'A', change: 1 }, // was #2
    { rank: 2, id: '20', title: 'B', change: 9 }, // new: "from 11th place"
    { rank: 3, id: '10', title: 'C', change: -2 }, // was #1
    { rank: 4, id: '13', title: 'D', change: 0 }, // was #4
    { rank: 5, id: '21', title: 'E' }, // unknown: not checked
    { rank: 6, id: '12', title: 'F', change: 1 }, // says #7, but was #3
    { rank: 7, id: '22', title: 'G', change: 1 }, // says #8, but was not in the top 10
    { rank: 8, id: '17', title: 'H', change: 3 }, // says new, but was #8
  ];
  assert.deepEqual(changeMismatches(before, after), [
    'F: the change says #7, the list says #3',
    'G: the change says #8, the list says not in the top 10',
    'H: the change says not in the top 10, the list says #8',
  ]);
});

test('a homepage week that does not fit the next week\'s rank changes is dropped', () => {
  const next = list('2').map((m) => ({ ...m, change: 11 - m.rank })); // all new
  const fits = decideWeeks([home(LAST_SAT, '1'), chart(SAT, '2', '2026-11-27', next)], []);
  assert.deepEqual(fits.weeks.map((w) => w.date), ['2026-11-20', '2026-11-27']);

  next[0] = { ...next[0], id: '15' }; // says new, but 15 was #6 on 11-20
  const { weeks, notes } = decideWeeks([home(LAST_SAT, '1'), chart(SAT, '2', '2026-11-27', next)], []);
  assert.deepEqual(weeks.map((w) => w.date), ['2026-11-27']);
  assert.match(notes[0], /^2026-11-27: rank changes do not fit 2026-11-20 .*; 2026-11-20 skipped$/);
});
