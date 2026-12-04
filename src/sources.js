// Where the weekly chart comes from. Sources are tried in order until one
// returns a valid top 10 that is newer than what we already have.

import { addDays, beijingDate, waybackTime } from './dates.js';
import { describeError, get } from './http.js';
import { checkMovies, normalizeMovies, parseRexxar, parseWeeklyHtml } from './parse.js';

const CHART_URL = 'https://movie.douban.com/chart';

/**
 * Each source: { name, label, live, fetch(ctx) → { date, movies, snapshot? } }.
 * `live` means the source shows Douban's current state. If a live source still
 * shows last week's chart, Douban has probably not updated yet.
 */
export const SOURCES = [
  {
    name: 'rexxar',
    label: '豆瓣移动版 API',
    live: true,
    async fetch() {
      const json = await get(
        'https://m.douban.com/rexxar/api/v2/subject_collection/movie_weekly_best/items?start=0&count=10',
        {
          json: true,
          // The API answers 400 without a Referer from m.douban.com.
          headers: { referer: 'https://m.douban.com/subject_collection/movie_weekly_best', accept: 'application/json' },
        },
      );
      return parseRexxar(json);
    },
  },
  {
    name: 'chart',
    label: '豆瓣排行榜网页',
    live: true,
    async fetch({ today }) {
      return parseWeeklyHtml(await get(CHART_URL), today);
    },
  },
  {
    name: 'jina',
    label: 'Jina Reader 转发网页',
    live: true,
    async fetch({ today }) {
      // r.jina.ai fetches the page from its own servers and returns the HTML.
      const headers = { 'x-return-format': 'html', 'x-no-cache': 'true' };
      if (process.env.JINA_API_KEY) headers.authorization = `Bearer ${process.env.JINA_API_KEY}`;
      return parseWeeklyHtml(await get(`https://r.jina.ai/${CHART_URL}`, { headers, timeout: 60_000 }), today);
    },
  },
  {
    name: 'wayback',
    label: 'Wayback Machine 快照',
    live: false,
    async fetch() {
      const rows = await get(
        'https://web.archive.org/cdx/search/cdx?url=movie.douban.com/chart&output=json&limit=-1&filter=statuscode:200&fl=timestamp',
        { json: true, timeout: 30_000 },
      );
      const ts = rows?.at(-1)?.[0];
      if (!/^\d{14}$/.test(ts ?? '')) throw new Error('no snapshot found');
      // "id_" returns the page as it was archived, without the Wayback toolbar.
      const html = await get(`https://web.archive.org/web/${ts}id_/${CHART_URL}`, { timeout: 60_000 });
      const result = parseWeeklyHtml(html, beijingDate(waybackTime(ts)));
      return { ...result, snapshot: `https://web.archive.org/web/${ts}/${CHART_URL}` };
    },
  },
];

/**
 * Try sources in order. `isNew(date)` decides if a result is worth keeping.
 * Returns { status: 'found' | 'stale' | 'failed', result?, attempts }.
 *   stale  – a live source still shows an old chart (Douban has not updated yet)
 *   failed – no source gave a usable answer
 */
export async function fetchChart({ sources = SOURCES, today = beijingDate(), isNew = () => true } = {}) {
  const attempts = [];
  for (const source of sources) {
    const started = Date.now();
    const attempt = { source: source.name, ok: false };
    attempts.push(attempt);
    try {
      const raw = await source.fetch({ today });
      if (!raw?.date) throw new Error('update date not found');
      if (raw.date > addDays(today, 1)) throw new Error(`update date ${raw.date} is in the future`);
      const movies = normalizeMovies(raw.movies ?? []);
      checkMovies(movies);
      attempt.date = raw.date;
      if (!isNew(raw.date)) {
        attempt.stale = source.live;
        attempt.error = `still shows the ${raw.date} chart`;
        continue;
      }
      attempt.ok = true;
      const result = { date: raw.date, source: source.name, movies };
      if (raw.snapshot) result.snapshot = raw.snapshot;
      return { status: 'found', result, attempts };
    } catch (err) {
      attempt.error = describeError(err);
    } finally {
      attempt.ms = Date.now() - started;
    }
  }
  return { status: attempts.some((a) => a.stale) ? 'stale' : 'failed', attempts };
}

export function sourceLabel(name) {
  return SOURCES.find((s) => s.name === name)?.label ?? name;
}
