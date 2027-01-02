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

想让主办方能给助手勾选它，再在 `packages/schema/src/capabilities.ts` 把工具归进一项能力。归进去之后，它只能经 `assistant` 服务检查后执行（见 [17](17-assistants.md)）。
发布、交换联系方式、发放邀请码不做成工具。

## 加一个内部接口方法或事件

- 方法：在 `internal/<名字>.ts` 里加一行 `method(输入, 输出)`，提供方实现。类型检查会指出漏掉的实现。
- 事件：在 `domain-events.ts` 里声明，发出方在自己的业务事务里写 `outbox`，订阅方在自己的消费组里处理。处理函数要能重复执行。

**只读还是写入**：契约里只读方法用 `query()`，对方暂时连不上（或回 502、503、504）时调用方重试一次；会写数据的用 `method()`，不重试。超时两种都不重试。拿不准就用 `method()`。

## 新增一个服务

例如以后做附件的 `file` 服务：

1. `services/file/`：`package.json`、`tsconfig.json`、`src/main.ts`，有表就加 `src/db.ts`（`pgSchema("file")`）。
2. `packages/db/src/roles.ts` 的 `SERVICE_ROLES` 加一项；第一个迁移由 `pnpm db:generate file` 生成（要包含 `CREATE SCHEMA`）。
3. `packages/schema/src/internal/file.ts` 加契约并在 `internal/index.ts` 导出。
4. `apps/gateway/src/routes.ts` 加服务名和路径前缀。
5. 在 `infra/compose.yaml` 和 `.github/workflows/ci.yml` 的镜像构建、启动检查里加入服务。有表的服务还要登记在 `apps/api/package.json` 的工作区开发依赖中并更新锁文件。迁移容器和 `api` 共用镜像，`turbo prune` 只保留清单里的依赖。漏掉的迁移会在写库前被拦截。
6. 有 AI 工具就把它的内网地址加进 `TOOL_SERVICE_URLS`。
7. `packages/service-kit/src/callers.ts` 登记它调谁、谁调它（没登记的调用运行时被拒绝）。compose 里只列它自己用到的变量，`gen-env.sh` 和 `.env.example` 加 `SERVICE_TOKEN_<名>`。

漏了哪一步，`apps/api/test/service-wiring.test.ts` 和 `architecture.test.ts` 会失败并指出是哪一项。`scripts/e2e/run.mjs` 需要手动加上新服务。

后端只有一种部署方式：每个服务一个进程（D63）。新服务还要在 `infra/compose.yaml` 顶部的 `x-service-urls` 加地址，在 `scripts/dev.mjs` 和 `scripts/e2e/run.mjs` 的端口表里登记，`infra/gen-env.sh` 和 `.env.example` 加数据库密码。测试要把几个模块装在同一个进程里时，写在 `apps/api/test/support/`，生产代码里不做这种装配。

**把表从一个服务搬到另一个**（`activity` 从 `event` 拆出时的做法）：接收方的第一个迁移发现旧表还在就 `ALTER TABLE … SET SCHEMA` 连数据搬过来，否则新建；原服务的迁移只删空表，里面还有数据就报错停下。两边分库时要先手工搬数据。

**公共部分直接用**：页面接口的登录和来源检查、请求体和路径参数校验用 `@jiaoji/server` 的 `httpGuards`、`jsonBody`、`uuidParam`；进程入口读必需的环境变量用 `requiredEnv`。要调用别的服务，先在 `architecture.test.ts` 的 `CALLS` 和 [13 第 4 节](13-microservices.md)的表里登记。

## 把一个服务分到独立的数据库

默认所有服务共用一个 Postgres 库，各用各的 schema 和账号。要分开某一个：

1. 对新库执行迁移和建账号：`DATABASE_URL=<新库> pnpm db:migrate`，再跑 `pnpm --filter @jiaoji/db roles`。
2. 搬数据：只搬它那个 schema。迁移不负责搬数据。
3. 把它的 `DATABASE_URL` 指到新库。
4. 投递器要读到所有库：`OUTBOX_DATABASES=core=…,identity=…`。名字会拼进事件编号，定下来就不要改。

端到端测试有分库模式（`E2E_SPLIT_DATABASES=1`），CI 两种都跑。

## 多实例

各服务的请求状态都放在 Postgres 或 Redis。推荐的召回索引是每个实例自己缓存一分钟的副本，实例之间最多差一分钟。

## 运行时的约定

服务进程用 `@jiaoji/server` 的 `serveService` 启动，下面这些就都有了：

| 能力 | 做法 |
| --- | --- |
| 存活 | `GET /healthz`：进程还在响应 |
| 就绪 | `GET /readyz`：数据库、Redis 任一不通回 503，并在 `failed` 里点名。compose 的健康检查用它 |
| 日志 | 一行一个 JSON，写到标准输出和错误输出。用 `@jiaoji/service-kit` 的 `log()`，不要直接 `console` |
| 请求号 | 网关给每个请求生成 `x-request-id`，下游日志和内部调用沿用它，按它可以串起一次请求 |
| 退出 | 收到 SIGTERM 后停止接新请求，等在途请求结束（长连接最多 6 秒），再关连接。要收尾的资源用 `onShutdown()` 登记 |

**网关限流**：默认每个会话每分钟 600 次、每个来源地址 6000 次，超了回 429。`GATEWAY_RATE_PER_SESSION`、`GATEWAY_RATE_PER_ADDRESS` 改上限，0 表示关掉。前面还有反向代理时设 `GATEWAY_TRUST_PROXY=1`，否则所有访问者会算成代理的那一个地址。计数在网关进程内，多开实例时上限按实例数放大。

还没有的：指标、链路追踪、报警、数据库备份和 HTTPS 入口。
