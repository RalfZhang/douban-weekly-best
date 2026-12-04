#!/usr/bin/env node
// Fetch this week's chart and save it to data/<year>.json.
//
//   node scripts/update.js                 normal run: stop early if this week is already saved
//   node scripts/update.js --force         fetch anyway, and fix the saved week if it differs
//   node scripts/update.js --dry-run       fetch and print (like --force), but do not save
//   node scripts/update.js --source chart  only try the named source(s); repeat the flag for more
//
// In GitHub Actions it writes `status` and `date` to $GITHUB_OUTPUT, and a JSON
// report to $REPORT_FILE for scripts/notify.js.
//   status: skipped | updated | unchanged | stale | failed | dry-run

import { appendFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { addDays, beijingDate, fridayOnOrBefore, weekday } from '../src/dates.js';
import { loadWeeks, saveWeek } from '../src/db.js';
import { describeError } from '../src/http.js';
import { fetchChart, SOURCES } from '../src/sources.js';

const { values: args } = parseArgs({
  options: {
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    source: { type: 'string', multiple: true },
  },
});

async function main() {
  const now = new Date();
  const today = beijingDate(now);
  const expected = fridayOnOrBefore(today);
  const weeks = await loadWeeks();
  const latest = weeks.at(-1)?.date ?? null;
  const report = { status: 'failed', today, expected, latest, attempts: [] };
  const fetchAnyway = args.force || args['dry-run'];
  console.log(`Today (Beijing): ${today} · expected chart: ${expected} · latest saved: ${latest ?? 'none'}`);

  // This week is done if we already have a chart newer than last week's Friday.
  // Comparing with last Friday (not this one) also covers a chart that Douban
  // publishes a day early or late.
  if (!fetchAnyway && latest && latest > addDays(expected, -7)) {
    console.log('This week is already saved. Nothing to do.');
    return { ...report, status: 'skipped' };
  }

  let sources = SOURCES;
  if (args.source?.length) {
    sources = SOURCES.filter((s) => args.source.includes(s.name));
    if (!sources.length) throw new Error(`unknown source; use: ${SOURCES.map((s) => s.name).join(', ')}`);
  }

  const isNew = fetchAnyway ? () => true : (date) => !latest || date > latest;
  const { status, result, attempts } = await fetchChart({ sources, today, isNew });
  report.attempts = attempts;
  for (const a of attempts) console.log(`  [${a.source}] ${a.ok ? `ok: ${a.date}` : a.error} (${a.ms} ms)`);

  if (status !== 'found') {
    console.log(status === 'stale' ? 'Douban has not updated the chart yet.' : 'All sources failed.');
    return { ...report, status };
  }

  const week = { ...result, fetchedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z') };
  report.week = week;
  if (weekday(week.date) !== 5) report.warning = `${week.date} is not a Friday`;
  console.log(`\nChart ${week.date} from ${week.source}:`);
  for (const m of week.movies) console.log(`  ${String(m.rank).padStart(2)}. ${m.title} (${m.id})${trend(m.change)}`);

  const saved = weeks.find((w) => w.date === week.date);
  if (saved && JSON.stringify(saved.movies) === JSON.stringify(week.movies)) {
    console.log('\nThe saved data is the same. Nothing to change.');
    return { ...report, status: 'unchanged' };
  }
  if (args['dry-run']) {
    console.log('\nDry run: not saved.');
    return { ...report, status: 'dry-run' };
  }
  const file = await saveWeek(week);
  console.log(`\nSaved to ${relative(process.cwd(), file)}`);
  return { ...report, status: 'updated' };
}

function trend(change) {
  if (change === undefined) return '';
  return change > 0 ? ` ↑${change}` : change < 0 ? ` ↓${-change}` : ' –';
}

let report;
try {
  report = await main();
} catch (err) {
  console.error(err);
  report = { status: 'failed', error: describeError(err), attempts: [] };
}
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `status=${report.status}\ndate=${report.week?.date ?? ''}\n`);
}
if (process.env.REPORT_FILE) {
  await writeFile(process.env.REPORT_FILE, JSON.stringify(report, null, 2));
}
process.exitCode = report.status === 'failed' ? 1 : 0;
