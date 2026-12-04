// Checks the real files in data/.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { isIsoDate } from '../src/dates.js';
import { DATA_DIR, formatYear, listYearFiles } from '../src/db.js';
import { checkMovies } from '../src/parse.js';

const SOURCES = ['rexxar', 'chart', 'jina', 'wayback'];

for (const file of await listYearFiles()) {
  test(`data/${file}`, async () => {
    const text = await readFile(join(DATA_DIR, file), 'utf8');
    const doc = JSON.parse(text);
    const year = Number(file.slice(0, 4));
    assert.equal(doc.year, year);
    assert.equal(text, formatYear(year, doc.weeks), 'file is not in the standard format');
    let previous = '';
    for (const week of doc.weeks) {
      assert.ok(isIsoDate(week.date), `bad date ${week.date}`);
      assert.equal(week.date.slice(0, 4), String(year), `${week.date} is in the wrong file`);
      assert.ok(week.date > previous, `${week.date} is not sorted or is repeated`);
      assert.ok(SOURCES.includes(week.source), `${week.date}: unknown source ${week.source}`);
      if (week.source === 'wayback') {
        assert.match(week.snapshot ?? '', /^https:\/\/web\.archive\.org\/web\/\d{14}\//, `${week.date}: snapshot link`);
      }
      checkMovies(week.movies);
      previous = week.date;
    }
  });
}
