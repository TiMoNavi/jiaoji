# 15 在现有后端上新增和修改功能

2026-12-30 更新。整体结构见 [13](13-microservices.md)，新增功能的要求见[扩展标准](21-extension-standard.md)。

## 用现有能力加一种功能

从[五分钟做一块交换书架](../extending/README.md)开始。下面的路径从仓库根目录算起。选一行，在对应位置新增一个目录，目录名和说明里的代号保持一致。

| 想做什么 | 放在哪里 | 对照什么 |
| --- | --- | --- |
| 图文、问卷、投票、接龙或自定登记表 | `services/activity/src/modules/<代号>/block.json`，选 `records` | [现有接龙](../../services/activity/src/modules/relay/block.json)和[设置、提交、导出与注销](../extending/records.md) |
| 在本机试用外部板块或小组件 | `services/activity/src/modules/<代号>/block.json`，选 `external`，同目录加 `window.txt` | [隔离窗口](../extending/window.md)默认关闭。平台核准版本和摘要，主办方同意所需权限，昵称和头像还要本人同意。外部代码只在浏览器的隔离窗口运行 |
| 活动起始配置 | `packages/schema/extensions/<代号>/template.json` | [共读会示例](../extending/template-ai.md)。模板只给起点，主办方仍可调整 1 到 12 个步骤 |
| 活动、团队或项目的海报和一次性起草 | `packages/schema/extensions/<代号>/` 下放 `poster.json`、`draft.json` 或其中一份 | [讲者介绍示例](../extending/poster-draft.md)。沿用所选宿主的字段、扫码目标和提交操作 |

板块说明只能选引擎已支持的操作。`access` 用来向用户说明权限，服务端按身份、入场资格和开放状态核验请求。内置的 `native` 和 `widget` 有配套代码。要了解特殊玩法怎样接入，可对照抽奖的[说明](../../services/activity/src/modules/lottery/block.json)、[服务实现](../../services/activity/src/modules/lottery/index.ts)、[数据类型](../../packages/schema/src/modules/lottery/model.ts)和[页面](../../packages/features/activities/src/modules/lottery/index.tsx)。只改 `engine` 不会生成这些实现。

### 生成和检查

1. 在根目录跑 `pnpm extensions:check`。这条命令先调用[生成器](../../scripts/extensions/generate.mjs)读取说明、校验字段和权限、生成索引，再运行扩展规则测试。开发中只想同步可用 `pnpm extensions:sync`。修改说明后重新生成，各包的 `src/generated/extensions/` 不手改、不提交。
2. `pnpm check` 包含上一步和 `pnpm check:architecture`。后者检查公共代码按板块名、活动类型或步骤编号分支、扩展间大段重复代码、服务反向依赖和对话绕过 LibreChat 等问题。
3. 用虚构活动分别核对主办方和成员能看到、能提交的内容。给同类板块添加两个实例，确认提交到一处的记录只在该处可见，关闭后旧页面无法提交，导出和注销符合说明。后台沿用[统一更新通道](../../services/activity/src/service/updates.ts)，收到变更后按当前权限重读。声明检查不覆盖通知投递和页面操作。

改已有说明时保留旧活动引用的代号，用旧设置和已有记录复测读取与操作。新建实例会保存说明版本 `kindVersion`，提高说明的 `version` 不会自动转换旧记录。外部窗口更新后要重新核准，有提交的旧实例不向新版交出数据，另加实例试用新版。

## 每样东西归哪里

| 要改的东西 | 位置 | 会牵动谁 |
| --- | --- | --- |
| 一个模块的表 | `services/<名字>/src/db.ts`，迁移在 `services/<名字>/migrations/` | 只有它自己 |
| 跨进程的模块接口 | `packages/schema/src/internal/<名字>.ts` | 提供方和调用方 |
| 领域事件 | `packages/schema/src/domain-events.ts` | 发的和订阅的 |
| 板块给助手用的只读工具 | 在本板块的 `block.json` 写 `ai` | 活动服务、对话服务和 LibreChat |
| 其他 MCP 工具 | 定义在 `packages/schema/src/mcp/`，实现在服务自己的 `tools.ts` | 提供方和对话服务 |
| 前端接口的类型 | `packages/schema/src/` | 前端和提供方 |
| 事件表、枚举、数据库账号、迁移执行器 | `packages/db` | 全部服务，改动要谨慎 |

修改 `packages/schema` 的公共契约时，在同一个提交里更新 [CHANGELOG.md](../../packages/schema/CHANGELOG.md)。只按已有格式新增扩展说明时，提交新目录即可。

## 改一张表

1. 改 `services/<名字>/src/db.ts`。
2. `pnpm db:generate <名字> --name 说明`，检查生成的 SQL。
3. 随代码一起提交。CI 的 `pnpm db:check` 会拦下“改了表却没生成迁移”。

`packages/db/migrations` 是 2026-12-23 之前的历史，已经冻结。各服务的 `0000_baseline` 只记录起点，不做任何改动。

不要跨模块建外键或联表查询。同进程调用对方公开函数，跨进程走内部接口或订阅事件。

## 加一个 AI 工具

先按[助手和可选总结](../extending/template-ai.md)确定目的、读者和字段。通用登记板块的 `ai` 填 `[]`，或声明一个 `activity.<代号>` 工具。可读合计 `totals`，只读图文页还可选公开正文 `public`。不能读取答卷和联系方式。面向参加者的工具把 `audience` 设为 `member`。新增能力把 `defaultEnabled` 设为 `false`，由主办方逐项开启。

生成器产出 `packages/schema/src/generated/extensions/assistant-tools.json`。[LibreChat 初始化](../../infra/librechat/assistant-tools.mjs)读取默认清单，对话服务按本场授权提供工具。不需要改启动脚本。关掉能力后，核对助手清单已移除该工具、服务端也拒绝旧授权。可对照[清单一致性测试](../../services/agent/test/assistant-tools.test.ts)和[服务端读取测试](../../services/activity/test/assistant-extension.test.ts)。两者都是离线测试，不能证明真正的 LibreChat 已连通。

画像访谈、办活动和本场助手等连续对话或自主调用工具的功能都走 LibreChat。执行前后核验本人与本场授权，服务不可用时提示用户，不切到直连模型。一次性起草只给建议，不调用工具。主办方按笔记起草总结可参照[已有说明](../../services/activity/src/modules/field_notes/block.json)的 `automation`。发布、交换联系方式、发放邀请码仍由人确认。

## 加一个内部接口方法或事件

- 在 [internal](../../packages/schema/src/internal/) 下对应模块的契约里添加方法，由提供方实现。类型检查会指出漏掉的实现。
- 在 [domain-events.ts](../../packages/schema/src/domain-events.ts) 里声明事件。发出方在自己的业务事务里写 `outbox`，订阅方在自己的消费组里处理。处理函数要能重复执行。

只读方法用 `query(输入, 输出)`，对方暂时连不上或回 502、503、504 时调用方重试一次。会写数据的用 `method(输入, 输出)`，不重试。超时两种都不重试。拿不准就用 `method()`。

## 新增一个服务

[D126](10-decisions.md)将业务进程限制在七组。新增玩法或页面复用现有组。只有密钥隔离、不可信文件或长时间等待 AI 需要单独边界时，才先写明具体原因和如何调整分组，再更新决定。

1. 在负责它的 `services/<模块>` 里放公开入口、业务、测试和迁移。宿主通过工作区依赖调用公开入口。子模块不监听端口，不引入反向依赖。
2. 有表的模块在 `packages/db/src/roles.ts` 登记自己的角色。按原分区生成迁移，把工作区依赖放入迁移镜像。组合角色从分组派生。
3. 同组通过公开函数合作，需要一起提交的操作传入同一事务。跨进程的契约登记在 `packages/schema/src/internal/` 和 [callers.ts](../../packages/service-kit/src/callers.ts)。对照 [service-groups.ts](../../packages/schema/src/service-groups.ts) 的宿主清单检查方向和地址。工具地址只给对话组。
4. 新网页路径在 [routes.ts](../../apps/gateway/src/routes.ts) 按方法和具体路径登记。启动脚本、Compose 和 CI 按实际宿主检查。通过 `pnpm check:architecture`、入口的[装配测试](../../apps/api/test/service-wiring.test.ts)、[模块边界测试](../../apps/api/test/architecture.test.ts)和分库联调核对。

## 把一个服务分到独立的数据库

数据库地址按进程分配。同一进程的模块共用数据库，各模块继续在原分区读写。单独运行某一组时先在目标库迁移，再按[角色脚本](../../packages/db/scripts/roles.ts)创建受限账号。需要时配置 `APP_<宿主>_DATABASE_URL` 和 `OUTBOX_DATABASES`。投递来源名会拼入事件编号，使用后保持稳定。迁移脚本不跨库搬数据。

分库联调 `E2E_SPLIT_DATABASES=1` 把一个组放在一个测试库。数据准备与权限测试见[联调说明](../../scripts/e2e/README.md)。

## 多实例

各服务的请求状态都放在 Postgres 或 Redis。推荐的召回索引是每个实例自己缓存一分钟的副本，实例之间最多差一分钟。

## 运行时的约定

服务进程用 `@jiaoji/server` 的 `serveService` 启动时，以下能力一并启用。

| 能力 | 做法 |
| --- | --- |
| 存活 | 用 `GET /healthz` 确认进程还在响应 |
| 就绪 | Compose 用 `GET /readyz` 检查已配置的数据库和 Redis。任一不通回 503，并在 `failed` 里点名 |
| 日志 | 一行一个 JSON，写到标准输出和错误输出。用 `@jiaoji/service-kit` 的 `log()`，不要直接 `console` |
| 请求号 | 网关给每个请求生成 `x-request-id`，下游日志和内部调用沿用它，按它可以串起一次请求 |
| 退出 | 收到 SIGTERM 后停止接新请求，等在途请求结束（长连接最多 6 秒），再关连接。要收尾的资源用 `onShutdown()` 登记 |

**网关限流**默认每个会话每分钟 600 次、每个来源地址 6000 次，超了回 429。`GATEWAY_RATE_PER_SESSION`、`GATEWAY_RATE_PER_ADDRESS` 改上限，0 表示关掉。前面还有反向代理时设 `GATEWAY_TRUST_PROXY=1`，否则所有访问者会算成代理的那一个地址。计数在网关进程内，多开实例时上限按实例数放大。

目前还没有指标、链路追踪、报警、数据库备份和 HTTPS 入口。
