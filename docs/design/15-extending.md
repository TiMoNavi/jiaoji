# 15 在现有后端上新增和修改功能

2026-12-23 起适用。整体结构见 [13](13-microservices.md)。

## 每样东西归哪里

| 要改的东西 | 位置 | 会牵动谁 |
| --- | --- | --- |
| 一个服务的表 | `services/<名字>/src/db.ts`，迁移在 `services/<名字>/migrations/` | 只有它自己 |
| 一个服务提供给别的服务的接口 | `packages/schema/src/internal/<名字>.ts` | 提供方和调用方 |
| 领域事件 | `packages/schema/src/domain-events.ts` | 发的和订阅的 |
| 给 AI 用的工具 | 定义在 `packages/schema/src/mcp/`，实现在服务自己的 `tools.ts` | 提供方；对话服务自动汇总 |
| 前端接口的类型 | `packages/schema/src/` | 前端和提供方 |
| 事件表、枚举、数据库账号、迁移执行器 | `packages/db` | 全部服务，改动要谨慎 |

改 `packages/schema` 时在同一个提交里写 `CHANGELOG.md`。

## 改一张表

1. 改 `services/<名字>/src/db.ts`。
2. `pnpm db:generate <名字> --name 说明`，检查生成的 SQL。
3. 随代码一起提交。CI 的 `pnpm db:check` 会拦下“改了表却没生成迁移”。

`packages/db/migrations` 是 2026-12-23 之前的历史，已经冻结。各服务的 `0000_baseline` 只记录起点，不做任何改动。

不要跨服务建外键或联表查询。要别人的数据，走它的内部接口或订阅它的事件。

## 加一个 AI 工具

在 `packages/schema/src/mcp/` 定义名称、参数和描述，在服务的 `tools.ts` 里用 `agentTool` 包装实现。服务已经在对话服务的 `TOOL_SERVICE_URLS` 里时不用改别处。
发布、交换联系方式、发放邀请码不做成工具。

## 加一个内部接口方法或事件

- 方法：在 `internal/<名字>.ts` 里加一行 `method(输入, 输出)`，提供方实现。类型检查会指出漏掉的实现。
- 事件：在 `domain-events.ts` 里声明，发出方在自己的业务事务里写 `outbox`，订阅方在自己的消费组里处理。处理函数要能重复执行。

## 新增一个服务

例如以后把活动玩法做成 `activity` 服务：

1. `services/activity/`：`package.json`、`tsconfig.json`、`src/main.ts`，有表就加 `src/db.ts`（`pgSchema("activity")`）。
2. `packages/db/src/roles.ts` 的 `SERVICE_ROLES` 加一项；第一个迁移由 `pnpm db:generate activity` 生成（要包含 `CREATE SCHEMA`）。
3. `packages/schema/src/internal/activity.ts` 加契约并在 `internal/index.ts` 导出。
4. `apps/gateway/src/routes.ts` 加服务名和路径前缀。
5. `infra/compose.yaml` 加服务；`.github/workflows/ci.yml` 的镜像构建和启动检查加上它。
6. 有 AI 工具就把它的内网地址加进 `TOOL_SERVICE_URLS`。

漏了哪一步，`apps/api/test/service-wiring.test.ts` 和 `architecture.test.ts` 会失败并指出是哪一项。`scripts/e2e/run.mjs` 需要手动加上新服务。

单进程部署（`apps/api`）是另一处装配：新服务如果也要能在单进程里跑，在 `apps/api/src/local/` 里接上。只独立部署的新服务可以不接。

## 把一个服务分到独立的数据库

默认所有服务共用一个 Postgres 库，各用各的 schema 和账号。要分开某一个：

1. 对新库执行迁移和建账号：`DATABASE_URL=<新库> pnpm db:migrate`，再跑 `pnpm --filter @jiaoji/db roles`。
2. 搬数据：只搬它那个 schema。迁移不负责搬数据。
3. 把它的 `DATABASE_URL` 指到新库。
4. 投递器要读到所有库：`OUTBOX_DATABASES=core=…,identity=…`。名字会拼进事件编号，定下来就不要改。

端到端测试有分库模式（`E2E_SPLIT_DATABASES=1`），CI 两种都跑。

## 多实例

各服务的请求状态都放在 Postgres 或 Redis。推荐的召回索引是每个实例自己缓存一分钟的副本，实例之间最多差一分钟。
