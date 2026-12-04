// Static site generator: turns the weeks from data/*.json into HTML in dist/.
//
//   /                 latest chart + list of years
//   /2026/            all movies of 2026 (first appearance order) + links to every week
//   /2026/11-27/      the chart of one week
//   /sitemap.xml /feed.xml /robots.txt /data/2026.json …

import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { weekday } from '../dates.js';
import { listYearFiles } from '../db.js';
import { escapeHtml, html, jsonLd, raw } from './html.js';

export const SITE_NAME = '豆瓣电影一周口碑榜存档';
const SHORT_NAME = '豆瓣口碑榜存档';
const TAGLINE = '每周记录豆瓣电影「一周口碑榜」的十部电影，可以按年份和日期回看历史榜单。';
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const CSS_FILE = fileURLToPath(new URL('./style.css', import.meta.url));

const ICON_SHAPES =
  '<rect width="32" height="32" rx="8" fill="#17803d"/>' +
  '<rect x="7" y="15" width="5" height="10" rx="1.5" fill="#fff"/>' +
  '<rect x="13.5" y="8" width="5" height="17" rx="1.5" fill="#fff"/>' +
  '<rect x="20" y="11.5" width="5" height="13.5" rx="1.5" fill="#fff"/>';
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${ICON_SHAPES}</svg>\n`;
const ICON = raw(`<svg viewBox="0 0 32 32" aria-hidden="true">${ICON_SHAPES}</svg>`);

// The year/date pickers jump to the page of the chosen option.
const NAV_SCRIPT =
  "for(const s of document.querySelectorAll('select[data-nav]'))s.addEventListener('change',()=>{location.href=s.value})";

// ---- URLs and date text ----------------------------------------------------

export const yearPath = (year) => `/${year}/`;
export const weekPath = (date) => `/${date.slice(0, 4)}/${date.slice(5)}/`;
const doubanUrl = (id) => `https://movie.douban.com/subject/${id}/`;
const yearOf = (date) => Number(date.slice(0, 4));
const monthDay = (date) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
const fullDate = (date) => `${yearOf(date)}年${monthDay(date)}`;
/** "11月27日", or "2025年12月26日" when the year is not `year`. */
const dateIn = (date, year) => (yearOf(date) === year ? monthDay(date) : fullDate(date));
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

// ---- Data helpers ------------------------------------------------------------

/** Movies of a year in order of first appearance, with weeks on the chart and best rank. */
export function summarizeYear(weeks) {
  const movies = new Map();
  for (const week of weeks) {
    for (const m of week.movies) {
      const entry = movies.get(m.id) ?? { id: m.id, title: m.title, first: week.date, weeks: 0, best: m.rank };
      entry.title = m.title; // keep the newest title
      entry.weeks += 1;
      entry.best = Math.min(entry.best, m.rank);
      movies.set(m.id, entry);
    }
  }
  return [...movies.values()];
}

function indexSite(weeks, options) {
  const byYear = new Map();
  for (const week of weeks) {
    const year = yearOf(week.date);
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(week);
  }
  const years = [...byYear.keys()].sort((a, b) => b - a);
  return { ...options, weeks, byYear, years, latest: weeks.at(-1) ?? null };
}

// ---- Parts -------------------------------------------------------------------

function trend(change) {
  if (change === undefined || change === null) return '';
  if (change > 0) {
    return html`<span class="trend up"><span aria-hidden="true">↑${change}</span><span class="sr">上升${change}位</span></span>`;
  }
  if (change < 0) {
    return html`<span class="trend down"><span aria-hidden="true">↓${-change}</span><span class="sr">下降${-change}位</span></span>`;
  }
  return html`<span class="trend"><span aria-hidden="true">–</span><span class="sr">排名不变</span></span>`;
}

function chartList(week) {
  return html`<ol class="chart">
${week.movies.map(
  (m) =>
    html`<li><span class="rank">${m.rank}</span><a class="title" href="${doubanUrl(m.id)}" target="_blank" rel="noopener">${m.title}</a>${trend(m.change)}</li>\n`,
)}</ol>`;
}

function picker(site, current) {
  if (!site.years.length) return '';
  const year = current?.year ?? site.years[0];
  const dates = (site.byYear.get(year) ?? []).map((w) => w.date).reverse();
  const selected = (yes) => (yes ? raw(' selected') : '');
  return html`<nav class="picker" aria-label="选择年份和日期">
<label><span class="sr">年份</span><select data-nav>${site.years.map(
    (y) => html`<option value="${yearPath(y)}"${selected(y === year)}>${y}年</option>`,
  )}</select></label>
<label><span class="sr">日期</span><select data-nav><option value="${yearPath(year)}"${selected(!current?.date)}>全年</option>${dates.map(
    (d) => html`<option value="${weekPath(d)}"${selected(d === current?.date)}>${monthDay(d)}</option>`,
  )}</select></label>
</nav>`;
}

function monthGrid(weeks) {
  const months = new Map();
  for (const w of weeks) {
    const month = Number(w.date.slice(5, 7));
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(w);
  }
  return html`<dl class="months">
${[...months].map(
  ([month, list]) =>
    html`<div><dt>${month}月</dt><dd>${list.map(
      (w) => html`<a href="${weekPath(w.date)}">${Number(w.date.slice(8, 10))}日</a>`,
    )}</dd></div>\n`,
)}</dl>`;
}

function breadcrumbs(site, trail) {
  if (!site.url) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: site.url + path,
    })),
  };
}

function itemList(name, movies) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    numberOfItems: movies.length,
    itemListElement: movies.map((m) => ({ '@type': 'ListItem', position: m.rank, name: m.title, url: doubanUrl(m.id) })),
  };
}

// ---- Pages -------------------------------------------------------------------

function homePage(site) {
  const latest = site.latest;
  if (!latest) {
    return { path: '/', title: SITE_NAME, description: TAGLINE, body: html`<h1>${SITE_NAME}</h1><p class="lead">${TAGLINE}</p><p>暂时还没有数据。</p>` };
  }
  const year = yearOf(latest.date);
  return {
    path: '/',
    title: `${SITE_NAME} | 每周口碑电影历史榜单`,
    description: clip(`${TAGLINE}最新一期（${fullDate(latest.date)}）：${latest.movies.map((m) => m.title).join('、')}`, 160),
    picker: { year, date: latest.date },
    lastmod: latest.date,
    jsonLd: [
      site.url && { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: `${site.url}/`, inLanguage: 'zh-CN' },
      itemList(`${fullDate(latest.date)}豆瓣电影一周口碑榜`, latest.movies),
    ],
    body: html`<h1>${SITE_NAME}</h1>
<p class="lead">${TAGLINE}豆瓣每周五更新，本站随后自动同步。</p>
<section>
<h2>最新一期 · <a href="${weekPath(latest.date)}"><time datetime="${latest.date}">${fullDate(latest.date)}</time></a></h2>
${chartList(latest)}
<p class="more"><a href="${yearPath(year)}">${year}年全年上榜电影 →</a></p>
</section>
<section>
<h2>历年存档</h2>
<ul class="years">
${site.years.map((y) => {
  const weeks = site.byYear.get(y);
  return html`<li><a href="${yearPath(y)}"><strong>${y}年</strong><span>${weeks.length} 期 · ${summarizeYear(weeks).length} 部电影</span></a></li>\n`;
})}</ul>
</section>`,
  };
}

function yearPage(site, year) {
  const weeks = site.byYear.get(year);
  const movies = summarizeYear(weeks);
  const name = `${year}年豆瓣电影一周口碑榜`;
  return {
    path: yearPath(year),
    title: `${name}全年上榜电影 | ${SHORT_NAME}`,
    description: clip(`${name}共 ${weeks.length} 期，${movies.length} 部电影上榜，按首次上榜时间排列：${movies.map((m) => m.title).join('、')}`, 160),
    picker: { year },
    lastmod: weeks.at(-1).date,
    jsonLd: [breadcrumbs(site, [[SITE_NAME, '/'], [`${year}年`, yearPath(year)]])],
    body: html`<h1><span class="kicker">豆瓣电影一周口碑榜</span>${year}年全年</h1>
<p class="meta">共 ${weeks.length} 期 · ${movies.length} 部电影上榜</p>
<section>
<h2>全年上榜电影</h2>
<p class="note">按首次上榜时间排列。周数：当年上榜的周数；最高：当年最好的名次。</p>
<div class="table-box">
<table>
<thead><tr><th scope="col" class="num">#</th><th scope="col">电影</th><th scope="col">首次上榜</th><th scope="col" class="num">周数</th><th scope="col" class="num">最高</th></tr></thead>
<tbody>
${movies.map(
  (m, i) =>
    html`<tr><td class="num idx">${i + 1}</td><td class="name"><a href="${doubanUrl(m.id)}" target="_blank" rel="noopener">${m.title}</a></td><td><a href="${weekPath(m.first)}">${monthDay(m.first)}</a></td><td class="num">${m.weeks}</td><td class="num">${m.best}</td></tr>\n`,
)}</tbody>
</table>
</div>
</section>
<section>
<h2>各期榜单</h2>
${monthGrid(weeks)}
</section>`,
  };
}

function weekPage(site, week, prev, next) {
  const year = yearOf(week.date);
  const name = `${fullDate(week.date)}豆瓣电影一周口碑榜`;
  return {
    path: weekPath(week.date),
    title: `${name} | ${SHORT_NAME}`,
    description: clip(`${name}前十名：${week.movies.map((m) => `${m.rank}.${m.title}`).join(' ')}`, 160),
    picker: { year, date: week.date },
    lastmod: week.date,
    jsonLd: [
      breadcrumbs(site, [[SITE_NAME, '/'], [`${year}年`, yearPath(year)], [monthDay(week.date), weekPath(week.date)]]),
      itemList(name, week.movies),
    ],
    body: html`<h1><span class="kicker">豆瓣电影一周口碑榜</span>${fullDate(week.date)}</h1>
<p class="meta"><time datetime="${week.date}">${WEEKDAYS[weekday(week.date)]}</time>更新 · 点击片名打开豆瓣条目</p>
${chartList(week)}
<nav class="pager" aria-label="其他日期">
${prev ? html`<a class="prev" href="${weekPath(prev.date)}" rel="prev">← ${dateIn(prev.date, year)}</a>` : html`<span class="prev"></span>`}
<a class="mid" href="${yearPath(year)}">${year}年全年</a>
${next ? html`<a class="next" href="${weekPath(next.date)}" rel="next">${dateIn(next.date, year)} →</a>` : html`<span class="next"></span>`}
</nav>`,
  };
}

function notFoundPage() {
  return {
    path: '/404.html',
    title: `页面不存在 | ${SHORT_NAME}`,
    description: '页面不存在。',
    noindex: true,
    body: html`<h1>页面不存在</h1>
<p class="meta">这个地址没有内容。可以回到<a href="/">首页</a>，或用上方的年份和日期重新选择。</p>`,
  };
}

function layout(site, page) {
  const canonical = site.url && !page.noindex ? site.url + page.path : '';
  const dataYear = page.picker?.year ?? site.years[0];
  const footer = [
    site.latest && html`最近更新：${fullDate(site.latest.date)}`,
    dataYear && html`<a href="/data/${dataYear}.json">${dataYear}年数据（JSON）</a>`,
    site.url && html`<a href="/feed.xml">订阅（Atom）</a>`,
    site.repoUrl && html`<a href="${site.repoUrl}">GitHub</a>`,
  ].filter(Boolean);
  const head = [
    html`<title>${page.title}</title>`,
    html`<meta name="description" content="${page.description}">`,
    canonical && html`<link rel="canonical" href="${canonical}">`,
    page.noindex && html`<meta name="robots" content="noindex">`,
    html`<meta property="og:type" content="website">`,
    html`<meta property="og:site_name" content="${SITE_NAME}">`,
    html`<meta property="og:title" content="${page.title}">`,
    html`<meta property="og:description" content="${page.description}">`,
    canonical && html`<meta property="og:url" content="${canonical}">`,
    html`<meta property="og:locale" content="zh_CN">`,
    html`<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">`,
    html`<meta name="theme-color" content="#1a1d1b" media="(prefers-color-scheme: dark)">`,
    html`<link rel="icon" href="/favicon.svg" type="image/svg+xml">`,
    site.url && html`<link rel="alternate" type="application/atom+xml" title="${SITE_NAME}" href="/feed.xml">`,
    html`<style>${raw(site.css)}</style>`,
    ...(page.jsonLd ?? []).filter(Boolean).map(jsonLd),
  ].filter(Boolean);

  return `<!doctype html>
${html`<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${head.map((line) => html`${line}\n`)}</head>
<body>
<header class="top">
<div class="wrap">
<a class="brand" href="/">${ICON}${SITE_NAME}</a>
${picker(site, page.picker)}
</div>
</header>
<main class="wrap">
${page.body}
</main>
<footer class="wrap foot">
<p>数据来自豆瓣电影「一周口碑榜」（<a href="https://movie.douban.com/chart">movie.douban.com/chart</a>），每周自动同步。本站为非官方存档，与豆瓣无关。</p>
<p>${footer.map((item, i) => html`${i ? ' · ' : ''}${item}`)}</p>
</footer>
<script>${raw(NAV_SCRIPT)}</script>
</body>
</html>
`}`;
}

// ---- Extra files ---------------------------------------------------------------

function sitemap(site, pages) {
  const urls = pages
    .filter((p) => !p.noindex)
    .map((p) => html`  <url><loc>${site.url + p.path}</loc>${p.lastmod ? html`<lastmod>${p.lastmod}</lastmod>` : ''}</url>\n`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('')}</urlset>
`;
}

function feed(site) {
  const recent = site.weeks.slice(-20).reverse();
  const updated = recent[0] ? `${recent[0].date}T00:00:00+08:00` : new Date().toISOString();
  const entry = (w) => {
    const url = site.url + weekPath(w.date);
    const list = `<ol>${w.movies.map((m) => `<li><a href="${doubanUrl(m.id)}">${escapeHtml(m.title)}</a></li>`).join('')}</ol>`;
    return html`  <entry>
    <title>${fullDate(w.date)}豆瓣电影一周口碑榜</title>
    <link href="${url}"/>
    <id>${url}</id>
    <updated>${w.date}T00:00:00+08:00</updated>
    <summary>${w.movies.map((m) => `${m.rank}. ${m.title}`).join('；')}</summary>
    <content type="html">${list}</content>
  </entry>
`;
  };
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-CN">
${html`  <title>${SITE_NAME}</title>
  <subtitle>${TAGLINE}</subtitle>
  <link href="${site.url}/feed.xml" rel="self"/>
  <link href="${site.url}/"/>
  <id>${site.url}/</id>
  <updated>${updated}</updated>
  <author><name>${SITE_NAME}</name></author>
${recent.map(entry)}`}</feed>
`;
}

async function writeOut(outDir, path, content) {
  const file = path.endsWith('/') ? join(outDir, path, 'index.html') : join(outDir, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

// ---- Build -------------------------------------------------------------------

/**
 * Write the whole site into `outDir` (the folder is deleted first).
 * `siteUrl` (e.g. "https://example.com") is needed for canonical links, the sitemap and the feed.
 * `dataDir`, when given, is copied to /data/ so others can download the JSON.
 */
export async function buildSite({ weeks, outDir, siteUrl = '', repoUrl = '', dataDir } = {}) {
  const out = resolve(outDir);
  if (out === resolve('/') || out === process.cwd()) throw new Error(`refusing to clear ${out}`);
  const url = siteUrl.trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\/[^/\s]+$/.test(url)) {
    throw new Error(`SITE_URL must look like https://example.com (got "${siteUrl}")`);
  }

  const sorted = [...weeks].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const css = (await readFile(CSS_FILE, 'utf8')).trim();
  const site = indexSite(sorted, { url, repoUrl, css });

  const pages = [homePage(site), ...site.years.map((year) => yearPage(site, year))];
  sorted.forEach((week, i) => pages.push(weekPage(site, week, sorted[i - 1], sorted[i + 1])));
  pages.push(notFoundPage());

  await rm(out, { recursive: true, force: true });
  for (const page of pages) await writeOut(out, page.path, layout(site, page));
  await writeOut(out, '/favicon.svg', FAVICON);
  await writeOut(out, '/robots.txt', `User-agent: *\nAllow: /\n${url ? `\nSitemap: ${url}/sitemap.xml\n` : ''}`);
  // Cloudflare reads this file: let other sites fetch the JSON data.
  await writeOut(out, '/_headers', '/data/*\n  Access-Control-Allow-Origin: *\n');
  if (url) {
    await writeOut(out, '/sitemap.xml', sitemap(site, pages));
    await writeOut(out, '/feed.xml', feed(site));
  }
  if (dataDir) {
    await mkdir(join(out, 'data'), { recursive: true });
    for (const file of await listYearFiles(dataDir)) await copyFile(join(dataDir, file), join(out, 'data', file));
  }
  return { pages: pages.length, weeks: sorted.length, years: site.years.length };
}
