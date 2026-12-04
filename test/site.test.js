import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { buildSite, summarizeYear } from '../src/site/build.js';

const movies = (ids, title = (id) => `电影${id}`) =>
  ids.map((id, i) => ({ rank: i + 1, id: String(id), title: title(id), change: i - 1 }));
const range = (from) => Array.from({ length: 10 }, (_, i) => from + i);

const weeks = [
  { date: '2025-12-26', source: 'chart', fetchedAt: 'x', movies: movies(range(100)) },
  { date: '2026-01-02', source: 'chart', fetchedAt: 'x', movies: movies([105, ...range(200).slice(1)], (id) => (id === 205 ? '<Tom & Jerry>' : `电影${id}`)) },
  { date: '2026-01-09', source: 'rexxar', fetchedAt: 'x', movies: movies([201, 105, ...range(300).slice(2)]) },
];

let out;
const read = (path) => readFile(join(out, path), 'utf8');
before(async () => {
  out = await mkdtemp(join(tmpdir(), 'dwb-site-'));
  await buildSite({ weeks, outDir: out, siteUrl: 'https://example.com/', repoUrl: 'https://github.com/x/y' });
});
after(() => rm(out, { recursive: true, force: true }));

test('writes every page and file', async () => {
  for (const path of [
    'index.html', '2025/index.html', '2026/index.html', '2025/12-26/index.html', '2026/01-02/index.html',
    '2026/01-09/index.html', '404.html', 'sitemap.xml', 'feed.xml', 'robots.txt', 'favicon.svg', '_headers',
  ]) {
    await access(join(out, path));
  }
});

test('week page: title, Douban links, escaping, pager and picker', async () => {
  const page = await read('2026/01-02/index.html');
  assert.match(page, /<title>2026年1月2日豆瓣电影一周口碑榜 \| 豆瓣口碑榜存档<\/title>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/example\.com\/2026\/01-02\/">/);
  assert.match(page, /href="https:\/\/movie\.douban\.com\/subject\/105\/"/);
  assert.match(page, /&lt;Tom &amp; Jerry&gt;/);
  assert.doesNotMatch(page, /<Tom & Jerry>/);
  assert.match(page, /rel="prev">← 2025年12月26日</);
  assert.match(page, /rel="next">1月9日 →</);
  assert.match(page, /<option value="\/2026\/01-02\/" selected>1月2日<\/option>/);
  assert.match(page, /<option value="\/2026\/" selected>2026年<\/option>/);
  assert.match(page, /"@type":"BreadcrumbList"/);
});

test('year page lists each movie once, in order of first appearance', async () => {
  const summary = summarizeYear(weeks.slice(1));
  assert.deepEqual(summary.slice(0, 3).map((m) => m.id), ['105', '201', '202']);
  const m105 = summary.find((m) => m.id === '105');
  assert.deepEqual([m105.first, m105.weeks, m105.best], ['2026-01-02', 2, 1]);
  assert.equal(summary.length, 10 + 8);

  const page = await read('2026/index.html');
  assert.match(page, /共 2 期 · 18 部电影上榜/);
  assert.equal(page.match(/subject\/105\//g).length, 1);
  assert.match(page, /<dt>1月<\/dt><dd><a href="\/2026\/01-02\/">2日<\/a><a href="\/2026\/01-09\/">9日<\/a><\/dd>/);
});

test('home page shows the latest week', async () => {
  const page = await read('index.html');
  assert.match(page, /最新一期 · <a href="\/2026\/01-09\/">/);
  assert.match(page, /<option value="\/2026\/01-09\/" selected>/);
  assert.match(page, /"@type":"WebSite"/);
});

test('sitemap, feed and robots use the site URL', async () => {
  const sitemap = await read('sitemap.xml');
  assert.match(sitemap, /<loc>https:\/\/example\.com\/<\/loc><lastmod>2026-01-09<\/lastmod>/);
  assert.match(sitemap, /<loc>https:\/\/example\.com\/2025\/12-26\/<\/loc>/);
  assert.doesNotMatch(sitemap, /404/);
  const feed = await read('feed.xml');
  assert.match(feed, /<entry>\s*<title>2026年1月9日豆瓣电影一周口碑榜<\/title>/);
  assert.match(feed, /<summary>[^<]*6\. &lt;Tom &amp; Jerry&gt;[^<]*<\/summary>/); // escaped once
  assert.match(feed, /<content type="html">[^<]*&amp;lt;Tom &amp;amp; Jerry&amp;gt;/); // HTML inside XML: twice
  assert.match(await read('robots.txt'), /Sitemap: https:\/\/example\.com\/sitemap\.xml/);
});

test('without SITE_URL: no canonical, sitemap or feed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dwb-site2-'));
  try {
    await buildSite({ weeks, outDir: dir });
    const page = await readFile(join(dir, 'index.html'), 'utf8');
    assert.doesNotMatch(page, /rel="canonical"/);
    await assert.rejects(access(join(dir, 'sitemap.xml')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects a bad SITE_URL', async () => {
  await assert.rejects(buildSite({ weeks, outDir: join(out, 'x'), siteUrl: 'example.com' }), /SITE_URL/);
});
