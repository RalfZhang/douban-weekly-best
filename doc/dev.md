# 开发文档

这个项目每周自动抓取豆瓣电影「一周口碑榜」，按年份存成 JSON 文件，并生成静态网站部署在 Cloudflare 上。网站功能和数据格式见 [README](../README.md)。

- **抓取**：GitHub Actions 每周六、周一、周三运行；多个来源依次尝试；结果发到 Telegram。
- **网站**：纯静态 HTML，无需 JavaScript；带 sitemap、Atom 订阅和结构化数据。
- **零依赖**：只需要 Node.js 22+，没有 npm 依赖。

## 数据来源

每次按下面的顺序尝试，拿到一份有效的、比已保存数据更新的榜单就停止：

| 顺序 | 名称 | 地址 | 说明 |
| --- | --- | --- | --- |
| 1 | `rexxar` | `m.douban.com/rexxar/api/v2/subject_collection/movie_weekly_best/items` | 豆瓣移动版网页使用的接口，返回 JSON，包含精确更新时间和排名变化。需要 `Referer` 头。 |
| 2 | `chart` | `movie.douban.com/chart` | 解析网页右侧的「一周口碑榜」。 |
| 3 | `jina` | `r.jina.ai` | 转发：由 Jina Reader 的服务器抓取豆瓣网页。用于 GitHub 的 IP 被豆瓣拦截的情况。可选设置 `JINA_API_KEY`。 |
| 4 | `wayback` | `web.archive.org` | Internet Archive 上最新的 `/chart` 快照，只有比已保存数据新时才会被采用。 |

每个来源的结果都要通过检查：正好 10 部、排名 1–10、ID 是数字、片名不为空、没有重复、日期不在未来。

测试过但没有采用的：

- `api.douban.com/v2/movie/weekly`：返回 `apikey_is_blocked`，旧的开放 API 已经关闭。
- `frodo.douban.com`（豆瓣 App 接口）：需要从 App 中提取的密钥做签名，不是公开接口。
- RSSHub 公共实例：被 Cloudflare 人机验证拦截。
- `douban.uieee.com` 等转发服务：返回 429 或已失效。

数据文件里每部电影占一行，方便看 git diff。

## 运行规则

GitHub Actions（`.github/workflows/update.yml`）在北京时间每周六、周一、周三 10:17 运行（cron 使用 UTC：`17 2 * * 6,1,3`）。豆瓣通常在周五下午更新。

1. 计算「本周应有的日期」：北京时间今天或之前最近的周五。
2. 如果已保存的最新一期晚于上周五，说明本周已经拿到，**直接结束，不发通知**。（和上周五比较，而不是和本周五比较，这样豆瓣提前或推迟一天更新也能正确处理。）
3. 否则依次尝试各来源。某个来源仍显示旧榜单时，记为「还没更新」，继续尝试下一个。
4. 结果和 Telegram 通知：

| 结果 | 做什么 | 通知 |
| --- | --- | --- |
| 拿到新榜单 | 保存 → 运行测试 → 提交 → 构建 → 部署 | ✅ 十部电影和网站链接（部署失败时为 ⚠️） |
| 豆瓣还没更新 | 什么都不改，下次运行再试 | ⏳ 提醒 |
| 所有来源失败 | 工作流标记为失败 | ❌ 每个来源的错误 |
| 本周已保存 | 直接结束 | 不发 |

在 Actions 页面可以手动运行 `Update chart`；勾选 `force` 会忽略第 2 步重新抓取，如果数据不同就覆盖。

## 网站生成

`npm run build` 把 `data/*.json` 生成到 `dist/`，页面列表见 [README](../README.md#网站上能看什么)，另外还有 `/sitemap.xml`、`/robots.txt` 和 `404.html`。

SEO：每个页面都是预先生成的 HTML，有独立的标题和描述（描述里包含片名）、canonical 链接、Open Graph、`BreadcrumbList` / `ItemList` 结构化数据、sitemap 和 Atom 订阅。这些绝对地址需要设置 `SITE_URL`；没设置时不生成 canonical 链接、sitemap 和订阅。

页脚的 GitHub 链接来自 `REPO_URL`，在 GitHub Actions 里会自动获取。

## 第一次部署

1. **GitHub**：创建仓库，把代码推送到 `main` 分支。
2. **Cloudflare**：
   - 如果账号还没有 `workers.dev` 子域名，先在控制台的 Workers 页面打开一次，按提示设置。
   - 创建 API Token：My Profile → API Tokens → Create Token → 模板「Edit Cloudflare Workers」。
   - 记下 Account ID（Workers 页面右侧）。
3. **Telegram**：用你的 bot 的 token；chat id 可以这样找：先给 bot 发一条消息，再打开 `https://api.telegram.org/bot<TOKEN>/getUpdates`，看 `chat.id`。
4. **GitHub 仓库设置** → Settings → Secrets and variables → Actions：

   | 类型 | 名称 | 值 |
   | --- | --- | --- |
   | Secret | `CLOUDFLARE_API_TOKEN` | 第 2 步的 token |
   | Secret | `CLOUDFLARE_ACCOUNT_ID` | 第 2 步的 Account ID |
   | Secret | `TELEGRAM_BOT_TOKEN` | bot token |
   | Secret | `TELEGRAM_CHAT_ID` | chat id |
   | Secret（可选） | `JINA_API_KEY` | Jina Reader 的 key，免费额度一般够用 |
   | Variable | `SITE_URL` | 网站地址，例如 `https://douban-weekly-best.<子域名>.workers.dev` 或你的域名 |

5. 在 Actions 页面手动运行一次 `Deploy site`。之后每次推送到 `main` 都会自动部署（`deploy.yml`，只改 `README.md` 或 `doc/` 时不部署），每周的新数据由 `update.yml` 自己部署。
6. 可选：
   - 自定义域名：Cloudflare 控制台 → Workers → `douban-weekly-best` → Settings → Domains & Routes（或在 `wrangler.jsonc` 里加 `routes`），然后修改 `SITE_URL`。本仓库的 `wrangler.jsonc` 使用 `douban-weekly-best.ralfz.com` 并关闭了 `workers.dev`，自己部署时需要改掉。
   - 在 Google Search Console、Bing Webmaster、百度搜索资源平台提交 `<SITE_URL>/sitemap.xml`。

## 本地开发

```sh
npm test                                   # 测试（解析器、数据文件、网站生成等）
npm run update -- --dry-run                # 抓取并打印（即使本周已保存），不保存
npm run update -- --dry-run --source chart # 只试某个来源：rexxar / chart / jina / wayback
npm run update                             # 抓取并保存到 data/
npm run backfill -- 2026 --dry-run         # 从 Wayback 快照补全某年缺少的周（见下文）
npm run build                              # 生成 dist/（可加 SITE_URL=https://…）
npm run preview                            # http://localhost:4321/
```

```
data/                 每年一个 JSON 文件
doc/                  文档
scripts/              命令行入口：update、backfill、notify、build、preview
src/dates.js          北京时间、周五、推算年份
src/parse.js          解析 rexxar JSON 和豆瓣网页
src/sources.js        数据来源和依次尝试的逻辑
src/wayback.js        Wayback Machine 快照列表和下载（限速、缓存）
src/backfill.js       从快照推算每周的榜单
src/db.js             读写 data/*.json
src/notify.js         Telegram 消息
src/site/             网站生成器和样式
test/                 测试和网页样本
wrangler.jsonc        Cloudflare Workers（纯静态资源）配置
```

## 补全历史数据

用 Internet Archive（Wayback Machine）的快照补全以前的榜单。在本机运行：

```sh
npm run backfill -- 2026 --dry-run   # 先看结果，不保存
npm run backfill -- 2026             # 保存到 data/2026.json
npm run backfill -- 2016 2017 2018   # 一次补几年
```

然后检查 `git diff data/`，运行 `npm test`，提交并推送。`deploy.yml` 会自动部署。

**怎么确定日期**

- `movie.douban.com/chart` 的快照：页面上有更新日期和名次变化，直接使用。
- 首页 `movie.douban.com` 的快照：快照更多，但没有日期，也没有名次变化。日期按快照时间（北京时间）推算：从周六到下个周五 08:00，显示的是前一个周五的榜单。
- 周五 08:00 以后的首页快照，可能是当天的新榜单，也可能是上周的。只有其中一周已知、并且快照和它不同时，才用它补另一周。

**检查**

- 已保存的周不会被修改，只补缺少的周。
- 每周最多用 2 个首页快照（最晚的和最早的），两个必须一致。
- 首页推算出的一周如果和上一周完全相同，说明快照时豆瓣还没更新，或者那周没有更新。这一周跳过。
- 下一周的名次变化必须和这一周的榜单对得上（豆瓣把新上榜的电影算作「从第 11 名上升」）。对不上时，跳过首页推算的那一周。

**结果**

- 写入对应年份的文件，`source` 为 `wayback`，`snapshot` 是所用的快照。网站会自动出现新的年份。
- 从首页得到的周没有 `change` 字段。

**注意**

- Wayback Machine 会封锁请求太快的客户端，所以每个请求之间等 4 秒。补一年大约要 5–10 分钟。
- 下载的快照缓存在 `.cache/wayback/`，再次运行不会重新下载。
- 2016 年的旧版页面也能解析：标题是「本周口碑榜」，日期是「7月15日 - 7月22日」，取结束日期。`test/fixtures/` 里有样本。

## 注意

- 公开仓库 60 天没有活动时，GitHub 会停用定时任务。这个项目每周都会自动提交，一般不会遇到；如果被停用，在 Actions 页面重新启用即可。
