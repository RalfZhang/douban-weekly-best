// The "database": one JSON file per year in data/, e.g. data/2026.json.
//
// {
//   "year": 2026,
//   "weeks": [                       ← sorted by date, oldest first
//     {
//       "date": "2026-11-27",        ← 更新时间 (Beijing date, usually a Friday)
//       "source": "rexxar",          ← where the data came from (see src/sources.js)
//       "snapshot": "https://web.archive.org/web/…",   ← only for Wayback data
//       "fetchedAt": "2026-11-28T02:17:43Z",
//       "movies": [
//         { "rank": 1, "id": "37215318", "title": "黑球", "change": 1 },
//         …
//       ]
//     }
//   ]
// }

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

const YEAR_FILE = /^\d{4}\.json$/;
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

export async function listYearFiles(dir = DATA_DIR) {
  try {
    return (await readdir(dir)).filter((f) => YEAR_FILE.test(f)).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/** All weeks from all year files, oldest first. */
export async function loadWeeks(dir = DATA_DIR) {
  const weeks = [];
  for (const file of await listYearFiles(dir)) {
    weeks.push(...JSON.parse(await readFile(join(dir, file), 'utf8')).weeks);
  }
  return weeks.sort(byDate);
}

/** Build a week record with a fixed key order. */
export function makeWeek({ date, source, snapshot, fetchedAt, movies }) {
  const week = { date, source };
  if (snapshot) week.snapshot = snapshot;
  week.fetchedAt = fetchedAt;
  week.movies = movies;
  return week;
}

/** Add a week to its year file, replacing any week with the same date. Returns the file path. */
export async function saveWeek(week, dir = DATA_DIR) {
  return (await saveWeeks([week], dir))[0];
}

/** Add weeks to their year files, replacing weeks with the same dates. Returns the file paths. */
export async function saveWeeks(newWeeks, dir = DATA_DIR) {
  const files = [];
  for (const [year, list] of Map.groupBy(newWeeks, (w) => Number(w.date.slice(0, 4)))) {
    const file = join(dir, `${year}.json`);
    let weeks = [];
    try {
      weeks = JSON.parse(await readFile(file, 'utf8')).weeks;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    const dates = new Set(list.map((w) => w.date));
    weeks = weeks.filter((w) => !dates.has(w.date)).concat(list.map(makeWeek)).sort(byDate);
    await mkdir(dir, { recursive: true });
    await writeFile(file, formatYear(year, weeks));
    files.push(file);
  }
  return files;
}

/** Pretty JSON with one movie per line, so git diffs stay small and readable. */
export function formatYear(year, weeks) {
  const field = ([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`;
  const movie = (m) => `        { ${Object.entries(m).map(field).join(', ')} }`;
  const week = (w) =>
    [
      '    {',
      ...Object.entries(w)
        .filter(([key]) => key !== 'movies')
        .map((entry) => `      ${field(entry)},`),
      '      "movies": [',
      w.movies.map(movie).join(',\n'),
      '      ]',
      '    }',
    ].join('\n');
  return `{\n  "year": ${year},\n  "weeks": [\n${weeks.map(week).join(',\n')}\n  ]\n}\n`;
}
