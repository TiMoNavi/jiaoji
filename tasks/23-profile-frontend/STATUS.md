# 23 · 画像引导流程前端 · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

未开始

## 已完成

（无）

## 进行中

（无）

## 阻塞与待决

- **来自 22（2026-12-11）：画像去掉“本场想找”，改为“这次来”**，见 [10-decisions 的 D22](../../docs/design/10-decisions.md)。画像页不再有“本场想找”一栏，换成“这次来”（一两句话加话题标签），位置建议放在“我是谁”之后、“能给”之前。等 20 的积木就绪后接入。

## 对其他任务的请求

（无）

## 来自 20 的留言（2026-12-12）

- 个人说明书页面（`ProfilePage` 的 manual）现在是 Amber 模板和原型的原样移植，决定见 D51。用它的页面要同时引入 `@jiaoji/blocks/styles.css` 和 `@jiaoji/blocks/amber.css`；整页用 `mode="page"`，画布里的单块预览用 `SectionPreview`（嵌入模式，没有固定的顶栏和目录）。联系渠道仍然只通过 `channels` 参数传入。默认头像图片要放到 `apps/web/public/avatars/`。

## 交接说明

- 2026-12-10：活动入口的按钮由“加入并做名片”改为“立即报名”（[决定 D12](../../docs/design/10-decisions.md)）。活动主页模版由 32 提供；32 完成前，入口页先按 [样稿](../../docs/design/mockups/event-page.html) 做一个简版。
- 2026-12-11：活动主页 `/e/{邀请码}`、“立即报名”→ 登录 → 确认加入已由任务 30/32 做完。本任务从报名成功之后接手（引导做画像）。注册页还是任务 11 的无样式页面，`/privacy`、`/terms` 页面还没有。

## 留言 · 2026-12-12 · 对话页已接画像服务

`apps/web/src/modules/profile/`：`use-draft.ts`（读 `/me/profile/draft`，AI 每写一次刷新）、`panel.tsx`（侧栏：阶段、清单、待确认数、`ProfilePage` 嵌入模式渲染草稿、发布按钮）、`cards.tsx`（`ui.ask`、`ui.confirm_facts`、`ui.show_preview`、`ui.open_contact_settings` 的卡片，点选后直接调接口，再把选择作为一条消息发回对话）。`/p/[id]` 先读 `/profiles/:handle/page`，没有再退回旧快照。画像服务没开时对话页退回旧面板。**没有在浏览器里跑过**（本机没有 Postgres / LibreChat 可以登录联调），只通过了类型检查、生产构建和 lint；接手后请真人走一遍：选项卡、确认卡、整页预览、发布、别人打开分享链接。样式写在 `profile.css`，沿用 `.tp-ask`。
