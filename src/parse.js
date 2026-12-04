// Parsers for the Douban weekly chart. Each parser returns { date, movies }:
//   date   – the chart's 更新时间 as "YYYY-MM-DD", or null if the page shows none
//   movies – [{ rank, id, title, change? }]
//            change > 0: moved up, < 0: moved down, 0: same place, missing: unknown

import { beijingDate, resolveMonthDay } from './dates.js';

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·',
  hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] !== '#') return NAMED_ENTITIES[code.toLowerCase()] ?? match;
    const hex = code[1] === 'x' || code[1] === 'X';
    const n = hex ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
  });
}

function plainText(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

// "一周口碑榜" (now), "本周口碑榜" (2016), "一周口碑电影榜" (homepage, app).
const HEADING = /<h2\b[^>]*>[^<]*(?:一周|本周)口碑(?:电影)?榜/;
const LIST_END = /<\/(?:ul|table)>/i;
const SUBJECT_LINK = /<a\b[^>]*?\bhref\s*=\s*["']?[^"'\s>]*\/subject\/(\d+)[^>]*>([\s\S]*?)<\/a>/i;
const RANK = /\bclass\s*=\s*["']?(?:[^"'>]*\s)?(?:no|order)(?=[\s"'>])[^>]*>\s*(\d+)\s*</i;
const TREND = /\bclass\s*=\s*["']?(?:[^"'>]*\s)?(up|down|stay)(?=[\s"'>])[^>]*>\s*(\d*)\s*</i;

/**
 * Parse the weekly chart box from a Douban page: movie.douban.com/chart
 * (live, via a proxy, or a Wayback snapshot from 2016 on) or the homepage
 * box on movie.douban.com (which has no date, so `date` is null).
 * `refDate` is used to find the year, because the page shows only month and day.
 */
export function parseWeeklyHtml(html, refDate = beijingDate()) {
  const heading = HEADING.exec(html);
  if (!heading) throw new Error('weekly chart section not found in page');
  let section = html.slice(heading.index);
  const end = LIST_END.exec(section);
  if (end) section = section.slice(0, end.index);

  // The date is shown before the first movie: in the <h2> now, in the first <li> in 2016.
  const firstLink = SUBJECT_LINK.exec(section);
  const header = firstLink ? section.slice(0, firstLink.index) : section;
  const date = parseChartDate(plainText(header), refDate);

  const movies = [];
  for (const chunk of section.split(/<(?:li|tr)\b/i).slice(1)) {
    const link = SUBJECT_LINK.exec(chunk);
    if (!link) continue;
    const rank = RANK.exec(chunk);
    const movie = {
      rank: rank ? Number(rank[1]) : movies.length + 1,
      id: link[1],
      title: plainText(link[2]),
    };
    const trend = TREND.exec(chunk);
    const change = trend ? toChange(trend[1], trend[2]) : undefined;
    if (change !== undefined) movie.change = change;
    movies.push(movie);
  }
  return { date, movies };
}

function parseChartDate(text, refDate) {
  // 2016: "7月15日 - 7月22日" (the chart date is the end). Now: "11月27日 更新".
  const range = /(\d{1,2})月(\d{1,2})日\s*[-–—~～至到]\s*(\d{1,2})月(\d{1,2})日/.exec(text);
  if (range) return resolveMonthDay(Number(range[3]), Number(range[4]), refDate);
  const single = /(\d{1,2})月(\d{1,2})日\s*更新/.exec(text);
  if (single) return resolveMonthDay(Number(single[1]), Number(single[2]), refDate);
  return null;
}

function toChange(kind, digits) {
  const k = kind.toLowerCase();
  if (k === 'stay') return 0;
  if (!digits) return undefined;
  return k === 'up' ? Number(digits) : -Number(digits);
}

/** Parse the JSON from m.douban.com/rexxar/api/v2/subject_collection/movie_weekly_best/items */
export function parseRexxar(json) {
  const items = json?.subject_collection_items;
  if (!Array.isArray(items)) throw new Error('subject_collection_items missing in response');
  // updated_at looks like "2026-11-27 16:29:41" (Beijing time).
  const updatedAt = String(json?.subject_collection?.updated_at ?? '');
  const date = /^\d{4}-\d{2}-\d{2}/.exec(updatedAt)?.[0] ?? null;
  const movies = items.map((item, i) => {
    const movie = {
      rank: Number(item.rank ?? item.rank_value ?? i + 1),
      id: String(item.id ?? ''),
      title: String(item.title ?? '').trim(),
    };
    const n = Number(item.rank_value_changed);
    if (item.trend_equal) movie.change = 0;
    else if (item.trend_up && n > 0) movie.change = n;
    else if (item.trend_down && n > 0) movie.change = -n;
    return movie;
  });
  return { date, movies };
}

/** Sort by rank and keep only known fields, in a fixed key order. */
export function normalizeMovies(movies) {
  return [...movies]
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank, id, title, change }) =>
      change === undefined ? { rank, id, title } : { rank, id, title, change },
    );
}

/** Throw if the list is not a full, clean top 10. */
export function checkMovies(movies, size = 10) {
  if (!Array.isArray(movies)) throw new Error('movie list missing');
  if (movies.length !== size) throw new Error(`expected ${size} movies, found ${movies.length}`);
  const seen = new Set();
  movies.forEach((m, i) => {
    const at = `#${i + 1}`;
    if (m.rank !== i + 1) throw new Error(`${at}: rank is ${m.rank}`);
    if (typeof m.id !== 'string' || !/^[1-9]\d{0,11}$/.test(m.id)) throw new Error(`${at}: bad id "${m.id}"`);
    if (typeof m.title !== 'string' || !m.title.trim()) throw new Error(`${at}: empty title`);
    if (seen.has(m.id)) throw new Error(`${at}: duplicate id ${m.id}`);
    if (m.change !== undefined && !Number.isInteger(m.change)) throw new Error(`${at}: bad change "${m.change}"`);
    seen.add(m.id);
  });
}
