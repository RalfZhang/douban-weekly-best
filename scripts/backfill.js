#!/usr/bin/env node
// Fill in past weeks from Wayback Machine snapshots (web.archive.org).
//
//   node scripts/backfill.js 2026             find the missing weeks of 2026 and save them
//   node scripts/backfill.js 2016 2017        several years
//   node scripts/backfill.js 2026 --dry-run   show what would be saved, but save nothing
//
// Weeks already in data/ are never changed. Downloaded snapshots are cached in
// .cache/wayback/, so a second run is fast. src/backfill.js explains how the
// date of each week is worked out.

import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { decideWeeks, homeCandidates, possibleWeeks, snapshotTime } from '../src/backfill.js';
import { addDays, beijingDate, fridayOnOrBefore, nearestFriday, waybackTime } from '../src/dates.js';
import { loadWeeks, saveWeeks } from '../src/db.js';
import { describeError } from '../src/http.js';
import { checkMovies, normalizeMovies, parseWeeklyHtml } from '../src/parse.js';
import { captureUrl, fetchCapture, listCaptures } from '../src/wayback.js';

const PAGES = { chart: 'movie.douban.com/chart', home: 'movie.douban.com/' };
const PER_WEEK = 2; // homepage snapshots to use for each week
const TRIES_PER_WEEK = 5; // homepage snapshots to try for each week
const MAX_FAILED_DOWNLOADS = 3; // in a row; then the archive is probably blocking us

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'dry-run': { type: 'boolean', default: false } },
});

const today = beijingDate();
const lastFriday = fridayOnOrBefore(today);
const years = [...new Set(positionals.map(Number))].sort();
if (!years.length || years.some((y) => !Number.isInteger(y) || y < 2005 || y > Number(today.slice(0, 4)))) {
  console.error('Usage: node scripts/backfill.js <year> [<year> …] [--dry-run]');
  process.exit(2);
}

/**
 * Fridays of a year before this week, oldest first. This week is left to
 * scripts/update.js: if it were saved here, update.js would skip the week.
 */
function fridaysOf(year) {
  const fridays = [];
  for (let d = fridayOnOrBefore(`${year}-12-31`); d >= `${year}-01-01`; d = addDays(d, -7)) {
    if (d < lastFriday) fridays.unshift(d);
  }
  return fridays;
}

const saved = await loadWeeks();
const savedWeeks = new Set(saved.map((w) => nearestFriday(w.date)));
const results = [];
const loaded = new Map(); // ts → result, or null if it did not work
let failedDownloads = 0;

/** Download and parse one snapshot. Returns the result, or null. */
async function load(page, capture) {
  if (loaded.has(capture.ts)) return loaded.get(capture.ts);
  const name = `${page} ${snapshotTime(capture.ts)}`;
  let html;
  try {
    html = await fetchCapture(capture);
    failedDownloads = 0;
  } catch (err) {
    console.log(`  ${name}  download failed: ${describeError(err)}`);
    if (++failedDownloads >= MAX_FAILED_DOWNLOADS) {
      throw new Error('the Wayback Machine is not answering. Try again later; downloaded snapshots are cached.');
    }
    loaded.set(capture.ts, null);
    return null;
  }
  let result = null;
  try {
    const { date, movies } = parseWeeklyHtml(html, beijingDate(waybackTime(capture.ts)));
    const list = normalizeMovies(movies);
    checkMovies(list);
    result = { ...capture, page, date, movies: list };
    results.push(result);
    console.log(`  ${name}  ${date ? `shows ${date}` : 'ok'}`);
  } catch (err) {
    console.log(`  ${name}  not usable: ${describeError(err)}`);
  }
  loaded.set(capture.ts, result);
  return result;
}

for (const year of years) {
  const missing = fridaysOf(year).filter((f) => !savedWeeks.has(f));
  console.log(`\n${year}: ${missing.length} weeks to find`);
  if (!missing.length) continue;

  // The chart dated late in December is still shown in early January.
  const [from, to] = [`${year}0101`, `${year + 1}0107`];
  const chart = await listCaptures(PAGES.chart, from, to);
  const home = await listCaptures(PAGES.home, from, to);
  console.log(`Wayback Machine: ${chart.length} snapshots of /chart, ${home.length} of the homepage`);

  // 1. The chart page shows its date, so try every one that may be from a missing week.
  for (const capture of chart) {
    if (possibleWeeks(capture.ts).some((w) => missing.includes(w))) await load('chart', capture);
  }

  // 2. Homepage snapshots for the weeks that are still missing.
  const found = new Set(results.filter((r) => r.date).map((r) => nearestFriday(r.date)));
  for (const week of missing.filter((w) => !found.has(w))) {
    let ok = 0;
    for (const capture of homeCandidates(home, week).slice(0, TRIES_PER_WEEK)) {
      if (ok >= PER_WEEK) break;
      if (await load('home', capture)) ok++;
    }
  }
}

const { weeks, notes } = decideWeeks(results, saved);
const wanted = new Set(years.map(String));
const add = weeks.filter((w) => {
  const week = nearestFriday(w.date);
  return wanted.has(w.date.slice(0, 4)) && week < lastFriday && !savedWeeks.has(week);
});
const HOW = { date: '', time: '', friday: ', Friday snapshot (by elimination)' };

for (const year of years) {
  const fridays = fridaysOf(year);
  const missing = [];
  console.log(`\n${year}:`);
  for (const friday of fridays) {
    const w = add.find((x) => nearestFriday(x.date) === friday);
    if (savedWeeks.has(friday)) console.log(`  ${friday}  already saved`);
    else if (!w) {
      console.log(`  ${friday}  not found`);
      missing.push(friday);
    } else {
      const agree = w.count > 1 ? `, ${w.count} snapshots agree` : '';
      console.log(`  ${w.date}  new  from ${w.snapshot.page} ${snapshotTime(w.snapshot.ts)}${HOW[w.how]}${agree}`);
    }
  }
  const found = add.filter((w) => w.date.startsWith(String(year))).length;
  console.log(`  → ${found} new, ${fridays.length - found - missing.length} already saved, ${missing.length} not found`);
}

if (notes.length) console.log(`\nNotes:\n${notes.map((n) => `  ${n}`).join('\n')}`);

if (args['dry-run']) {
  console.log('\nDry run: nothing saved.');
} else if (add.length) {
  const fetchedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const files = await saveWeeks(
    add.map((w) => ({ date: w.date, source: 'wayback', snapshot: captureUrl(w.snapshot), fetchedAt, movies: w.movies })),
  );
  console.log(`\nSaved ${add.length} weeks to ${files.map((f) => relative(process.cwd(), f)).join(', ')}`);
} else {
  console.log('\nNothing new to save.');
}
