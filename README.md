# 豆瓣电影一周口碑榜存档

豆瓣电影的「一周口碑榜」（[movie.douban.com/chart](https://movie.douban.com/chart) 右侧）每周五更新一次，但不保留历史。这里每周自动保存一期，可以按年份和日期回看往期榜单，也可以直接下载数据。

**网站：<https://douban-weekly-best.ralfz.com>**

## 网站上能看什么

| 地址 | 内容 |
| --- | --- |
| [`/`](https://douban-weekly-best.ralfz.com/) | 最新一期榜单、历年存档 |
| `/2026/` | 2026 年所有上榜电影（去重，按首次上榜时间排列，含上榜周数和最高名次）和各期链接 |
| `/2026/11-27/` | 2026 年 11 月 27 日那一期，带上一期、下一期链接 |
| `/feed.xml` | Atom 订阅（最近 20 期） |
| `/data/2026.json` | 原始数据（见下文） |

- 页面顶部的「年份」「日期」下拉框可以跳到任意一期。
- 每部电影都链接到豆瓣条目页。
- 不需要 JavaScript 也能正常浏览。

## 订阅

把 <https://douban-weekly-best.ralfz.com/feed.xml> 加到 RSS 阅读器里，每周有新榜单时会收到一条。

## 更新时间

- 豆瓣通常在周五下午更新榜单。
- 本站一般在**周六上午**（北京时间）收录新一期。
- 如果豆瓣推迟更新，本站会在周一、周三上午再试。

存档从 2026 年 11 月 27 日那一期开始。更早的历史数据计划从 Internet Archive 的网页快照补全。

## 下载数据

每年一个 JSON 文件，每周一条记录，每条十部电影。两种方式获取：

- 网站：`https://douban-weekly-best.ralfz.com/data/<年份>.json`（允许跨域，可以在网页里直接 `fetch`）
- 本仓库：[`data/`](data/) 目录。每周一次提交，可以用 git 历史查看变化。

### 格式

```jsonc
// data/2026.json
{
  "year": 2026,
  "weeks": [
    {
      "date": "2026-11-27",              // 榜单更新日期（北京时间，通常是周五）
      "source": "rexxar",                // 数据从哪里抓到的
      "fetchedAt": "2026-12-04T06:27:22Z",
      "movies": [
        { "rank": 1, "id": "37215318", "title": "黑球", "change": 1 },
        { "rank": 3, "id": "36847425", "title": "可能的爱", "change": -2 }
        // … 共 10 部
      ]
    }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `date` | 豆瓣显示的更新日期，`YYYY-MM-DD`。文件内按日期从早到晚排列。 |
| `source` | 数据来源：`rexxar` / `chart` / `jina` / `wayback`。一般不用关心，详见[开发文档](doc/dev.md#数据来源)。 |
| `snapshot` | 仅 `wayback` 来源有：所用的 Internet Archive 快照地址 |
| `fetchedAt` | 抓取时间（UTC） |
| `movies[].rank` | 名次，1–10 |
| `movies[].id` | 豆瓣条目 ID，页面地址是 `https://movie.douban.com/subject/<id>/` |
| `movies[].title` | 片名（豆瓣显示的中文名） |
| `movies[].change` | 与上周相比的名次变化：正数上升，负数下降，`0` 不变；没有这个字段表示未知 |

## 问题反馈

发现数据缺失或有误，欢迎提 [Issue](https://github.com/RalfZhang/douban-weekly-best/issues)。

想了解抓取方式、自己部署一份或参与开发，请看 [doc/dev.md](doc/dev.md)。

## 声明

本站为非官方存档，与豆瓣无关。榜单数据来自豆瓣电影。
