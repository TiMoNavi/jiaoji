# 15 在现有后端上新增和修改功能

2026-12-29 按 D126 更新。整体结构见 [13](13-microservices.md)。

## 每样东西归哪里

| 要改的东西 | 位置 | 会牵动谁 |
| --- | --- | --- |
| 一个模块的表 | `services/<名字>/src/db.ts`，迁移在 `services/<名字>/migrations/` | 只有它自己 |
| 跨进程的模块接口 | `packages/schema/src/internal/<名字>.ts` | 提供方和调用方 |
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

不要跨模块建外键或联表查询。同进程调用对方公开函数，跨进程走内部接口或订阅事件。

## 加一个 AI 工具

按[扩展标准](21-extension-standard.md)先确定允许读取的字段和目的。画像、办活动和本场助手由 LibreChat 调用 MCP 工具，执行前后核验本人与本场授权。发布、交换联系方式、发放邀请码仍由人确认。一次性起草只能给出建议，不能调用工具。

## 加一个内部接口方法或事件

- 方法：在 `internal/<名字>.ts` 里加一行 `method(输入, 输出)`，提供方实现。类型检查会指出漏掉的实现。
- 事件：在 `domain-events.ts` 里声明，发出方在自己的业务事务里写 `outbox`，订阅方在自己的消费组里处理。处理函数要能重复执行。

**只读还是写入**：契约里只读方法用 `query()`，对方暂时连不上（或回 502、503、504）时调用方重试一次；会写数据的用 `method()`，不重试。超时两种都不重试。拿不准就用 `method()`。

## 新增一个服务

[D126](10-decisions.md)将业务进程限制在七组。新增玩法或页面复用现有组。只有密钥隔离、不可信文件或长时间等待 AI 需要单独边界时，才先写明具体原因和如何调整分组，再更新决定。

1. 在负责它的 `services/<模块>` 里放公开入口、业务、测试和迁移。宿主通过工作区依赖调用公开入口。子模块不监听端口，不引入反向依赖。
2. 有表的模块在 `packages/db/src/roles.ts` 登记自己的角色。按原分区生成迁移，把工作区依赖放入迁移镜像。组合角色从分组派生。
3. 同组通过公开函数合作，需要一起提交的操作传入同一事务。跨进程的契约登记在 `packages/schema/src/internal/` 和 `packages/service-kit/src/callers.ts`。对照 `service-groups.ts` 的宿主清单检查方向和地址。工具地址只给对话组。
4. 新网页路径在 `apps/gateway/src/routes.ts` 按方法和具体路径登记。启动脚本、Compose 和 CI 按实际宿主检查。通过 `pnpm check:architecture`、入口的 `service-wiring.test.ts`、`architecture.test.ts` 和分库联调核对。

## 把一个服务分到独立的数据库

数据库地址按进程分配。同一进程的模块共用数据库，各模块继续在原分区读写。单独运行某一组时先在目标库迁移，再按[角色脚本](../../packages/db/scripts/roles.ts)创建受限账号。需要时配置 `APP_<宿主>_DATABASE_URL` 和 `OUTBOX_DATABASES`。投递来源名会拼入事件编号，使用后保持稳定。迁移脚本不跨库搬数据。

分库联调 `E2E_SPLIT_DATABASES=1` 把一个组放在一个测试库。数据准备与权限测试见[联调说明](../../scripts/e2e/README.md)。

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
