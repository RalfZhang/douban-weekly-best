// Work out past weeks of the chart from Wayback Machine snapshots, for
// scripts/backfill.js. There is no network code here, so it is easy to test.
//
// Two Douban pages show the weekly chart:
//   movie.douban.com/chart – shows the update date ("11月27日 更新") and rank changes.
//   movie.douban.com       – the homepage: the same top 10, but no date and no changes.
//
// A homepage snapshot gets its date from the time it was taken. Douban updates
// the chart on Friday during the day (Beijing time), so a snapshot taken from
// Saturday until Friday 08:00 shows the chart of the Friday before. A snapshot
// taken later on a Friday may show that day's chart or the one from a week
// before. It is used only when one of the two is already known and the
// snapshot shows something else.
//
// Checks before a week is used:
//   - all snapshots used for the week show the same list;
//   - a homepage week is not the same as the week before (that would mean the
//     snapshot was taken before Douban updated, or Douban skipped a week);
//   - the rank changes shown the week after fit its list.

import { addDays, beijingDate, fridayOnOrBefore, nearestFriday, waybackTime, weekday } from './dates.js';

const UPDATE_STARTS_AT = 8; // Beijing hour on Friday from which the chart may change

/** "2026-11-28 14:17" (Beijing time) for a Wayback timestamp. */
export function snapshotTime(ts) {
  return new Date(waybackTime(ts).getTime() + 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
}

/** The chart dates a homepage snapshot can show: one Friday, or two on a Friday after 08:00. */
export function possibleWeeks(ts) {
  const at = waybackTime(ts);
  const date = beijingDate(at);
  const friday = fridayOnOrBefore(date);
  if (weekday(date) !== 5) return [friday];
  const hour = (at.getUTCHours() + 8) % 24;
  return hour < UPDATE_STARTS_AT ? [addDays(friday, -7)] : [addDays(friday, -7), friday];
}

/**
 * Homepage snapshots to try for a week, best first: the ones that can only show
 * that week (the latest, the earliest, then the rest). Friday ones that may
 * show it only when there are none of those. `captures` must be oldest first.
 */
export function homeCandidates(captures, week) {
  const sure = [];
  const maybe = [];
  for (const capture of captures) {
    const weeks = possibleWeeks(capture.ts);
    if (weeks.includes(week)) (weeks.length === 1 ? sure : maybe).push(capture);
  }
  const list = sure.length ? sure : maybe;
  return list.length <= 2 ? list.toReversed() : [list.at(-1), list[0], ...list.slice(1, -1).toReversed()];
}

const sameList = (a, b) => a.length === b.length && a.every((m, i) => m.id === b[i].id);
const hasChanges = (r) => r.movies.some((m) => m.change !== undefined);
const label = (r) => `${r.page} ${snapshotTime(r.ts)}`;
const place = (n) => (n > 10 ? 'not in the top 10' : `#${n}`);

/** Rank changes in `list` that do not fit `before`, the list one week earlier. */
export function changeMismatches(before, list) {
  const rankBefore = new Map(before.map((m) => [m.id, m.rank]));
  const bad = [];
  for (const m of list) {
    if (m.change === undefined) continue;
    // Douban shows a movie that was not in the top 10 as coming from 11th place.
    const expected = Math.min(m.rank + m.change, 11);
    const actual = rankBefore.get(m.id) ?? 11;
    if (expected !== actual) bad.push(`${m.title}: the change says ${place(expected)}, the list says ${place(actual)}`);
  }
  return bad;
}

/**
 * Decide the chart of each week.
 *   results – parsed snapshots: [{ ts, url, page, date, movies }]. `date` is the
 *             date shown on the page, or null (homepage).
 *   saved   – weeks already in data/: [{ date, movies }].
 * Returns { weeks, notes }:
 *   weeks – new weeks only, oldest first: [{ date, movies, snapshot, how, count }].
 *           `snapshot` is the result used; `how` is 'date' (shown on the page),
 *           'time' (snapshot time) or 'friday' (Friday snapshot, by elimination);
 *           `count` is how many snapshots agree.
 *   notes – lines for a person to read: conflicts and skipped weeks.
 * Weeks are keyed by the nearest Friday, so a chart dated a day early or late still
 * counts as that week.
 */
export function decideWeeks(results, saved) {
  const lists = new Map(saved.map((w) => [nearestFriday(w.date), w.movies]));
  const weeks = new Map();
  const notes = [];

  function settle(week, date, group, how) {
    group.sort((a, b) => (a.ts < b.ts ? -1 : 1));
    const known = lists.get(week);
    if (known) {
      for (const r of group) {
        if (!sameList(r.movies, known)) notes.push(`${week}: ${label(r)} shows a different list from the known one; not used`);
      }
      return;
    }
    let use = group;
    if (how !== 'date') {
      // A snapshot taken before a late update still shows the week before.
      const before = lists.get(addDays(week, -7));
      const fresh = before ? group.filter((r) => !sameList(r.movies, before)) : group;
      if (fresh.length) use = fresh;
    }
    if (use.some((r) => !sameList(r.movies, use[0].movies))) {
      notes.push(`${week}: snapshots show different lists (${use.map(label).join(', ')}); skipped`);
      return;
    }
    const best = use.find(hasChanges) ?? use.at(-1);
    lists.set(week, best.movies);
    weeks.set(week, { date, movies: best.movies, snapshot: best, how, count: use.length });
  }

  // 1. Pages that show their date.
  const dated = Map.groupBy(results.filter((r) => r.date), (r) => r.date);
  for (const date of [...dated.keys()].sort()) settle(nearestFriday(date), date, dated.get(date), 'date');

  // 2. Homepage snapshots that can show only one week. Oldest week first, so the
  //    week before is known when looking for a late update.
  const undated = results.filter((r) => !r.date).map((r) => ({ ...r, weeks: possibleWeeks(r.ts) }));
  const sure = Map.groupBy(undated.filter((r) => r.weeks.length === 1), (r) => r.weeks[0]);
  for (const week of [...sure.keys()].sort()) settle(week, week, sure.get(week), 'time');

  // 3. Friday snapshots: one of the two weeks is known, and the snapshot shows something else.
  const guessed = [];
  for (const r of undated.filter((x) => x.weeks.length === 2)) {
    const [before, after] = r.weeks.map((w) => lists.get(w));
    if (after && !before && !sameList(r.movies, after)) guessed.push({ ...r, week: r.weeks[0] });
    else if (before && !after && !sameList(r.movies, before)) guessed.push({ ...r, week: r.weeks[1] });
  }
  const byWeek = Map.groupBy(guessed, (r) => r.week);
  for (const week of [...byWeek.keys()].sort()) settle(week, week, byWeek.get(week), 'friday');

  // 4. A homepage week with the same list as the week before is not a new chart.
  for (const [week, w] of weeks) {
    const before = lists.get(addDays(week, -7));
    if (w.how !== 'date' && before && sameList(before, w.movies)) {
      notes.push(`${week}: same list as ${addDays(week, -7)} (snapshot taken before the update, or no update that week); skipped`);
      weeks.delete(week);
    }
  }

  // 5. The rank changes of a week must fit the list of the week before. When they
  //    do not, a homepage week is dropped, because its date is only a guess.
  for (const [week, list] of [...lists].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const prevWeek = addDays(week, -7);
    const before = lists.get(prevWeek);
    if (!before || !(weeks.has(week) || weeks.has(prevWeek))) continue;
    const bad = changeMismatches(before, list);
    if (!bad.length) continue;
    const guess = weeks.get(prevWeek)?.how !== 'date' && weeks.has(prevWeek);
    notes.push(`${week}: rank changes do not fit ${prevWeek} (${bad.join('; ')})${guess ? `; ${prevWeek} skipped` : ''}`);
    if (guess) weeks.delete(prevWeek);
  }

  return { weeks: [...weeks.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), notes };
}
