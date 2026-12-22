# 30 · 活动领域服务 · 进度

## 留言 · 2026-12-18 · 活动事实上下文

- `EventContext` 增加活动地点与已入场成员数，活动服务在读取已发布活动上下文时提供这两项事实。API 测试已覆盖地点和人数。

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，首版后端完成：建、改、发布、邀请码、报名与审批、成员管理、AI 起草、`EventRead`。测试和本机浏览器联调通过；还没在真实 PostgreSQL 上跑过迁移。

## 留言 · 2026-12-16 · 发布后 AI 修改与海报背景

- 已发布活动的 AI 提议暂存到关联对话，主办方确认后保存到原活动。事实原话核验和发布、成员权限保持不变。活动背景图 ID 保存在现有 JSONB `events.settings`，对象放私有 ObjectStore，无新增数据库迁移。
- 接口见 `apps/api/src/events/README.md`。定向覆盖在 `event-tools.test.ts`、`events.test.ts`。

## 已完成

- 迁移 `0002_shallow_umar.sql`：`events`、`event_profiles`、`event_members`。
- `apps/api/src/events/`，接口说明见 [README](../../apps/api/src/events/README.md)。
- `packages/schema/src/event.ts`，已记 CHANGELOG。
- 测试 `apps/api/test/events.test.ts`：权限矩阵、公开接口不含面向人群、移出后不能再加入、审批、名额、换码、AI 起草。

## 进行中

（无）

## 对话里起草（D31）

- `event.get_draft`、`event.propose` 已实现并转 stable：`apps/api/src/events/tools.ts`，由 `createEventModule(...).tools` 返回，`apps/api/src/index.ts` 注册进 MCP 网关。
- 新接口 `GET /api/events/by-conversation/{conversationId}`：给右栏预览读对话正在写的活动，只有对话主人能读。
- 另 3 个占位工具（`apply_template`、`generate_cover`、`propose_page`）暂不做。

## 阻塞与待决

- 迁移要在真实 PostgreSQL 上执行一次（`pnpm db:migrate`）。
- AI 起草用假模型测过，没有调过真实 DeepSeek。
- 还没做：邀请码有效期和次数上限、邀请码查询限流、时段切换与 `event.phase.changed`、`EventRead.phases`、主办方转交、微信群码。

## 对其他任务的请求

- 21、41 在服务端用 `createEventModule(...).read`，替换 `mocks` 里的 `createEventReadStub`。

## 交接说明

- 2026-12-10：活动功能已简化（[决定 D12](../../docs/design/10-decisions.md)），任务书已同步修改。开工前先读 [11](../../docs/design/11-event-creation.md)。
- `packages/schema` 还没改：要补的字段见 11 第 3 节；占位工具 `event.apply_template`、`event.generate_cover`、`event.propose_page` 首版不做。
- 2026-12-11：本机联调不需要 Docker：`pnpm --filter @jiaoji/api dev:local` 加 `pnpm --filter @jiaoji/web dev`，打开 `http://localhost:3000/events`。用内存数据库和只填名字的测试登录（`apps/api/test/local-server.ts`），重启后数据清空。
- 接真实 Logto 时，页面经 Next 转发接口，所以 `AUTH_PUBLIC_ORIGIN` 要设为页面来源（本机是 `http://localhost:3000`），Logto 回调白名单相应改成 `http://localhost:3000/api/auth/callback`。
- 2026-12-12（集成分支 `claude/profile-service-integration-ee0b8d`，契约变更见 `packages/schema/CHANGELOG.md`）：活动加了参加者名单可见范围 `people_visibility`（`organizer | members | public`，默认 `members`，迁移 `0003_event_people_visibility.sql`），新接口 `GET /invites/{code}/people` 只返回昵称、handle、身份和入场时间；14–17 周岁的成员只对本场的人显示（D5）。可见范围只有主办方能在管理页改，不在 `EventDraftField` 里。测试见 `apps/api/test/events.test.ts` 最后一条。读取还没走 `policy` 模块，和活动模块其他接口一样在服务里判定。
- 2026-12-12（续二）：主办方的更多选项（契约见 `packages/schema/CHANGELOG.md`，迁移 `0004_home_and_event_options`）：暂停报名（`registration_paused`）、报名截止（`join_deadline`）、活动公告（`announcement`）；公开接口多了 `registration: open | paused | closed`，暂停或截止后新的报名返回 409，已报名的不受影响。新接口：`POST /events/{id}/duplicate`（复制成新草稿，不带日期、邀请码和成员）、`POST /events/{id}/end`（提前结束：已开始的才行，结束时间改成现在）、`DELETE /events/{id}`（只能删草稿）。这三项选项不在 `EventDraftField` 里，AI 不能改。测试见 `apps/api/test/events.test.ts` 最后一条。
- 2026-12-12：活动广场（决定 D50）：帖子、评论、点赞、图片、相册，只有本场成员和主办方；迁移 `0005_event_plaza`，逻辑在 `apps/api/src/events/plaza.ts`，测试 `apps/api/test/plaza.test.ts`（13 条）。接口见 `apps/api/src/events/README.md`。没做：举报和审核、@人和通知。
- 2026-12-12：（D51）图片放对象存储（`apps/api/src/storage`，复用 `S3_*`，没配则图片 503）；帖子可编辑、可发公告、可筛选；`events.settings` 板块设置（广场/相册开关、谁能发帖）；迁移 `0006_event_plaza_objects`。测试 `plaza.test.ts`、`storage.test.ts`。**部署要点**：线上要配好 `S3_*` 才有图片功能；0005/0006 迁移编号若与其他分支冲突，需要重新生成。

## 留言 · 2026-12-14 · 活动像一个群组：结束只影响“加入”（决定 D53）

- 结束之后：不能再加入（410）；成员照样用本场推荐、广场发帖评论；做画像照样能做，但不再带这场活动的信息。新增 `service.currentEventId`（画像用，只取没结束的）、`service.matchEventId`（找人用，没结束的优先，都结束了用最近一场）、`endedAt()`。
- 完整流程测试：`apps/api/test/event-lifecycle.test.ts`（7 项，建活动 → BCDE 加入、做画像、B 中途更新、推荐、广场 → 结束后各项）；真实 LibreChat + DeepSeek 上的 `tools/profile-trial/lifecycle.ts` 跑出 35/36 项通过，唯一没过的是曝光控制（同一个人每小时最多被推荐 3 次）拦下了第 4 次，是设计行为，已改成说明。
- 顺手修了：广场发帖在真实 Postgres 上 500（限流查询把 `Date` 直接塞进原始 SQL，postgres-js 不认，内存库认，所以单元测试没发现）；画像服务在事务里去查活动服务，并发多了连接池会互相等死，改为事务外先取（`prefetchLens`）。
- 建议：广场相关的集成测试最好也跑一遍真实 Postgres（目前只有内存库）。

## 2026-12-22 画像只留一套发布数据（13 的 M1）

- `profile_snapshots` 停止读写；`GET/PUT /me/profile` 和 `PublicProfile.profile` 已删除。“有没有画像”只看 `profile_heads.published_pub_no`。
- 活动成员简卡改读 `/profiles/{handle}/page`。
