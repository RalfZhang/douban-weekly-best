// Build and send the Telegram message for one run of scripts/update.js.

import { sourceLabel } from './sources.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const link = (url, text) => `<a href="${esc(url)}">${esc(text)}</a>`;
const weekPath = (date) => `/${date.slice(0, 4)}/${date.slice(5)}/`;

function trend(change) {
  if (change === undefined) return '';
  return change > 0 ? ` ↑${change}` : change < 0 ? ` ↓${-change}` : ' –';
}

function attemptLine(a) {
  // An attempt with a date but not ok parsed fine but showed an old chart.
  const why = a.ok ? '成功' : a.date ? `仍是 ${a.date} 的榜单` : a.error;
  return `• ${esc(a.source)}：${esc(why)}`;
}

/**
 * `report` is the JSON written by scripts/update.js (null if it crashed early).
 * `env` holds SITE_URL, RUN_URL and the GitHub step outcomes
 * COMMIT_OUTCOME / BUILD_OUTCOME / DEPLOY_OUTCOME ("success", "failure", "skipped", …).
 */
export function buildMessage(report, env = {}) {
  const site = (env.SITE_URL ?? '').replace(/\/+$/, '');
  const logs = env.RUN_URL ? link(env.RUN_URL, '查看运行日志') : '';
  const lines = [];

  if (!report || report.error) {
    lines.push('❌ <b>豆瓣口碑榜：更新脚本出错</b>');
    if (report?.error) lines.push(`<code>${esc(report.error)}</code>`);
    if (logs) lines.push(logs);
    return lines.join('\n');
  }

  const { status, week } = report;
  if ((status === 'updated' || status === 'unchanged') && week) {
    const problems = [];
    if (status === 'updated') {
      if (env.COMMIT_OUTCOME && env.COMMIT_OUTCOME !== 'success') problems.push('数据检查或提交到仓库失败');
      else if (env.BUILD_OUTCOME && env.BUILD_OUTCOME !== 'success') problems.push('网站构建失败');
      else if (env.DEPLOY_OUTCOME && env.DEPLOY_OUTCOME !== 'success') problems.push('网站部署失败');
    }
    const icon = problems.length ? '⚠️' : status === 'updated' ? '✅' : 'ℹ️';
    lines.push(`${icon} <b>豆瓣一周口碑榜 ${week.date}</b>`);
    if (status === 'unchanged') lines.push('重新获取完成，数据没有变化。');
    lines.push('');
    for (const m of week.movies) {
      lines.push(`${m.rank}. ${link(`https://movie.douban.com/subject/${m.id}/`, m.title)}${trend(m.change)}`);
    }
    lines.push('', `来源：${esc(sourceLabel(week.source))}`);
    const failed = report.attempts.filter((a) => !a.ok);
    if (failed.length) lines.push('之前尝试的来源：', ...failed.map(attemptLine));
    if (report.warning) lines.push(`注意：${esc(report.warning)}`);
    if (problems.length) lines.push(`❗ ${problems.join('，')}。${logs}`);
    else if (site && status === 'updated') lines.push(link(site + weekPath(week.date), '在网站上查看'));
    return lines.join('\n');
  }

  if (status === 'stale') {
    const shown = report.attempts.find((a) => a.stale)?.date ?? report.latest;
    lines.push('⏳ <b>豆瓣一周口碑榜还没有更新</b>');
    lines.push(`本周应为 ${report.expected}，页面仍是 ${shown} 的榜单。下次自动运行时会再试。`);
  } else {
    lines.push('❌ <b>豆瓣一周口碑榜获取失败</b>');
    lines.push(`本周应为 ${report.expected}，所有来源都没有成功：`);
  }
  lines.push(...report.attempts.map(attemptLine));
  if (logs) lines.push(logs);
  return lines.join('\n');
}

export async function sendTelegram(token, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) throw new Error(`Telegram API error ${res.status}: ${body.description ?? 'unknown'}`);
}
