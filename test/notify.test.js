import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMessage } from '../src/notify.js';

const week = {
  date: '2026-12-04',
  source: 'chart',
  movies: [
    { rank: 1, id: '1', title: 'A <b>&</b>', change: 2 },
    { rank: 2, id: '2', title: 'B', change: -1 },
    { rank: 3, id: '3', title: 'C', change: 0 },
  ],
};
const env = { SITE_URL: 'https://example.com/', RUN_URL: 'https://github.com/x/y/actions/runs/1' };

test('updated: list, source, failed sources and site link', () => {
  const text = buildMessage(
    { status: 'updated', week, attempts: [{ source: 'rexxar', ok: false, error: 'HTTP 403' }, { source: 'chart', ok: true }] },
    { ...env, COMMIT_OUTCOME: 'success', BUILD_OUTCOME: 'success', DEPLOY_OUTCOME: 'success' },
  );
  assert.match(text, /^✅ <b>豆瓣一周口碑榜 2026-12-04<\/b>/);
  assert.match(text, /1\. <a href="https:\/\/movie\.douban\.com\/subject\/1\/">A &lt;b&gt;&amp;&lt;\/b&gt;<\/a> ↑2/);
  assert.match(text, /2\. .*B<\/a> ↓1/);
  assert.match(text, /3\. .*C<\/a> –/);
  assert.match(text, /来源：豆瓣排行榜网页/);
  assert.match(text, /• rexxar：HTTP 403/);
  assert.match(text, /<a href="https:\/\/example\.com\/2026\/12-04\/">在网站上查看<\/a>/);
});

test('updated but deploy failed: warning with log link', () => {
  const text = buildMessage(
    { status: 'updated', week, attempts: [{ source: 'chart', ok: true }] },
    { ...env, COMMIT_OUTCOME: 'success', BUILD_OUTCOME: 'success', DEPLOY_OUTCOME: 'failure' },
  );
  assert.match(text, /^⚠️/);
  assert.match(text, /网站部署失败/);
  assert.match(text, /查看运行日志/);
  assert.doesNotMatch(text, /在网站上查看/);
});

test('stale: says which chart is still shown', () => {
  const text = buildMessage(
    {
      status: 'stale',
      expected: '2026-12-04',
      latest: '2026-11-27',
      attempts: [{ source: 'rexxar', ok: false, stale: true, date: '2026-11-27', error: 'still shows the 2026-11-27 chart' }],
    },
    env,
  );
  assert.match(text, /^⏳/);
  assert.match(text, /本周应为 2026-12-04，页面仍是 2026-11-27 的榜单/);
  assert.match(text, /• rexxar：仍是 2026-11-27 的榜单/);
});

test('failed: lists every source error', () => {
  const text = buildMessage(
    {
      status: 'failed',
      expected: '2026-12-04',
      attempts: [{ source: 'rexxar', ok: false, error: 'HTTP 403' }, { source: 'chart', ok: false, error: 'timed out' }],
    },
    env,
  );
  assert.match(text, /^❌ <b>豆瓣一周口碑榜获取失败<\/b>/);
  assert.match(text, /• rexxar：HTTP 403\n• chart：timed out/);
});

test('missing report or crash: error message', () => {
  assert.match(buildMessage(null, env), /更新脚本出错/);
  assert.match(buildMessage({ status: 'failed', error: 'boom <x>', attempts: [] }, env), /<code>boom &lt;x&gt;<\/code>/);
});
