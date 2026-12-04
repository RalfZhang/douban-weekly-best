// Old copies of Douban pages from the Internet Archive's Wayback Machine,
// for scripts/backfill.js.
//
// Requests go one at a time with a pause between them, because the archive
// blocks clients that send too many. Downloaded pages are kept in
// .cache/wayback/, so a second run does not download them again.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_AGENT } from './http.js';

export const CACHE_DIR = fileURLToPath(new URL('../.cache/wayback/', import.meta.url));

// The archive answers HTTP 429 (too many requests) even at one request every
// 4 seconds, so wait longer.
const PAUSE_MS = 8_000; // between requests
const RETRY_WAIT_MS = [60_000, 120_000]; // after HTTP 429, 5xx, a network error or a timeout

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
let readyAt = 0;

async function request(url, timeout) {
  for (let attempt = 0; ; attempt++) {
    await sleep(readyAt - Date.now());
    let error;
    let retry = true;
    let wait = RETRY_WAIT_MS[attempt];
    try {
      const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(timeout) });
      const text = await res.text();
      if (res.ok) return { url: res.url, text };
      error = new Error(`HTTP ${res.status}`);
      retry = res.status === 429 || res.status >= 500;
      const after = Number(res.headers.get('retry-after'));
      if (after > 0) wait = Math.max(wait ?? 0, Math.min(after, 300) * 1000);
    } catch (err) {
      error = err;
    } finally {
      readyAt = Date.now() + PAUSE_MS;
    }
    if (!retry || attempt >= RETRY_WAIT_MS.length) throw error;
    await sleep(wait);
  }
}

/**
 * Captures of a page that returned HTTP 200, oldest first: [{ ts, url }].
 * `page` is like "movie.douban.com/chart"; `from` and `to` are UTC dates
 * ("YYYYMMDD", both included). `ts` is the 14-digit UTC timestamp.
 */
export async function listCaptures(page, from, to) {
  const query = new URLSearchParams({ url: page, from, to, output: 'json', fl: 'timestamp,original', filter: 'statuscode:200' });
  const { text } = await request(`https://web.archive.org/cdx/search/cdx?${query}`, 120_000);
  const rows = text.trim() ? JSON.parse(text) : [];
  const seen = new Set();
  const captures = [];
  for (const [ts, url] of rows.slice(1)) {
    if (!/^\d{14}$/.test(ts) || seen.has(ts)) continue;
    seen.add(ts);
    captures.push({ ts, url });
  }
  return captures;
}

/** The page exactly as it was archived ("id_" means without the Wayback toolbar). */
export async function fetchCapture({ ts, url }, cacheDir = CACHE_DIR) {
  const file = join(cacheDir, `${ts}_${url.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_')}.html`);
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const res = await request(`https://web.archive.org/web/${ts}id_/${url}`, 60_000);
  // If this capture cannot be shown, the archive redirects to another one,
  // and the time of that one could point to the wrong week.
  const got = /\/web\/(\d{14})/.exec(res.url)?.[1];
  if (got !== ts) throw new Error(`the archive sent another snapshot (${got ?? res.url})`);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(file, res.text);
  return res.text;
}

/** Link to a capture in the normal Wayback viewer. */
export function captureUrl({ ts, url }) {
  return `https://web.archive.org/web/${ts}/${url}`;
}
