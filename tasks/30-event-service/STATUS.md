# 30 · 活动领域服务 · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，首版后端完成：建、改、发布、邀请码、报名与审批、成员管理、AI 起草、`EventRead`。测试和本机浏览器联调通过；还没在真实 PostgreSQL 上跑过迁移。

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
