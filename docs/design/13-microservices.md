# 13 · 微服务架构：前后端拆分

> 2026-12-22 起草，方向由产品方决定（[10 · D57](10-decisions.md)）。本文是目标架构和迁移路线，**代码尚未按此修改**。第 12 节列出还没定的事。

## 1. 结论

- **后端**拆成 1 个网关和 9 个业务服务：`identity`、`event`、`activity`、`material`、`contact`、`profile`、`match`、`agent`、`assistant`。文档解析（`parser`，Python）保持独立。
- **前端**拆成 3 个应用：公开站 `site`、工作台 `app`、运营后台 `admin`。不用微前端框架。
- **数据**归各服务所有：先共用一个 Postgres 实例，每个服务一个 schema 和一个数据库账号，数据库层面就读不到别人的表。
- **通信**只有两种：内部 HTTP 接口（要立即得到结果时）和领域事件（通知别人“变了”时）。
- **迁移**逐个服务搬，不停机重写。先在现有程序里把边界切干净，再拆进程。

![总体架构](diagrams/13-system.svg)

## 2. 为什么这样切

现在的 `apps/api` 是一个进程，10 个业务目录共用一套表。要解决的问题都来自边界不清：

| 现状（2026-12-22 核对 `main`） | 拆分后 |
| --- | --- |
| 推荐直接读 `users`、`consents`、`event_members`、`facts`、`publications` 等表 | 推荐只有自己的 schema，画像事实经 `profile` 接口按用途取 |
| 各模块往 `outbox` 写事件，没有代码消费 | 每个服务自带投递器，事件真正送达 |
| 注销只标记账号状态，数据没有删除 | 各服务收到事件后删自己的数据，`identity` 逐项核对 |
| 曝光计数在内存里，重启清零 | `match` 的表里持久保存 |
| 画像有 `publications` 和 `profile_snapshots` 两套发布数据 | 只留 `publications` |
| `me` 模块混着头像、联系方式、画像快照、引导资料 | 按归属分到 `identity`、`contact`、`profile` |

切分依据有三条：

1. **谁拥有这份数据**，就由谁负责。一张表只属于一个服务。
2. **安全要求不同的分开**：`contact` 保管联系方式的加密密钥，`material` 处理不可信文件。
3. **负载特点不同的分开**：`agent` 维持长连接，`match` 等待模型，`material` 消耗 CPU 和内存。

广场（帖子、评论、相册）暂留在 `event`：它完全依赖活动成员身份，单独拆出来几乎每次请求都要回查。

## 3. 服务清单

| 服务 | 职责 | 拥有的表 | 现有代码 |
| --- | --- | --- | --- |
| **gateway** | 验证会话、来源检查、限流、路由、聚合页面数据、SSE 透传。**没有数据库，不写业务规则** | 无 | `app.ts` 和各模块重复的 `signedIn`、`writer` |
| **identity** | 登录、会话、同意、主页地址、名片信息（姓名、头像、年龄段）、注销编排 | `users` `identities` `identity_sessions` `identity_flows` `identity_rate_limits` `handle_redirects` `consents` `user_avatars`，新增 `deletion_jobs` | `auth/` `account/`、`me/` 的头像 |
| **event** | 活动、活动档案、邀请码、广场 | `events` `event_profiles` `event_posts` `event_post_images` `event_post_comments` `event_post_likes` | `events/` |
| **onboarding** | 注册登录后的初步资料 | `onboarding_profiles` | `services/onboarding` |
| **signup** | 报名、审批、退出、成员身份、参加者名单 | `event_members` | `services/signup` |
| **share** | 邀请页、活动海报。没有数据库 | 无 | `services/share` |
| **material** | 上传、扫描、解析、抓取链接、脱敏、照片说明 | `materials` `material_chunks` `material_redactions` `link_snapshots` `media` | `materials/`、`apps/worker` |
| **contact** | 联系方式加密、二维码、交换请求、访问记录 | `contact_channels` `contact_qr_codes` `contact_grants` `contact_access_log` | `contacts/`、`me/` 的联系方式 |
| **profile** | 事实、版式、发布、访谈状态、按访问者裁剪 | `facts` `fact_revisions` `layouts` `publications` `profile_heads` `builder_sessions` | `profile/` |
| **match** | 需求推理、召回、评分、曝光控制、找人会话 | 新增 `match_cards` `exposures` `personal_limits`；会话状态在 Redis | `match/` |
| **agent** | 对话与历史、LibreChat 代理、SSE、MCP 网关、AI 审计与用量 | `conversations` `messages` `agent_runs` `tool_calls` | `agent/` `mcp/` |
| **activity** | 日程、签到、组队、项目、比赛、打卡、抽奖板块和它们的 AI 工具（见 [16](16-activity-plan.md)） | `activities` `activity_actions` | `services/activity` |
| **roster** | 主办方名单：Excel/CSV 导入、核验认领、资料预填、表单。没有 AI 工具 | `rosters`、`entries`、`access_log` | `services/roster` |
| **file** | 项目附件：直传凭据、类型识别、病毒扫描、版本与归属、短时下载链接。只有内部接口 | `files` | `services/file` |
| **assistant** | 能力目录、每场活动的助手配置、检查并转发 AI 的工具调用（见 [17](17-assistants.md)） | `assistants` `capability_calls` | `services/assistant` |

另外，每个业务服务都有自己的 `outbox` 和 `processed_events`。`profile_snapshots` 迁移完成后删除。

## 4. 依赖规则

下面是**代码里实际的同步调用**（2026-12-24 核对）。`apps/api/test/architecture.test.ts` 里有同一张表，多出一条依赖测试就失败；要加依赖，两处一起改。

| 服务 | 同步调用 |
| --- | --- |
| `identity` | `event`（注册时带邀请码） |
| `file` | `identity` |
| `roster` | `identity`、`event`、`profile` |
| `material` | `identity` |
| `contact` | `identity`、`event` |
| `event` | `identity`、`agent`、`profile` |
| `activity` | `identity`、`event`、`file` |
| `match` | `identity`、`event`、`activity`、`profile` |
| `profile` | `identity`、`event`、`agent`、`contact`、`material` |
| `assistant` | `identity`、`event`、提供 AI 工具的服务 |
| `agent` | `identity`、`assistant`、提供 AI 工具的服务 |
| `core`（页面拼装） | `identity`、`contact`、`profile`、`event`、`material`、`agent`、`activity`、`roster`（后两个用于主办方统计） |

提供 AI 工具的服务：`profile`、`event`、`activity`、`match`、`material`，以及 `core`（只有访谈里确认头像这一个）。它们用同一套接口（第 5.3 节），对话和助手服务经 `TOOL_SERVICE_URLS` 发现它们。

```mermaid
flowchart TD
  agent --> assistant
  agent -. 工具 .-> profile & event & activity & match
  assistant -. 工具 .-> profile & event & activity & match
  assistant --> event
  activity --> event & file
  api --> activity & roster
  roster --> identity & event & profile
  match --> activity & event & profile
  profile --> contact & material & event & agent
  contact --> event
  event --> profile & agent
```

图里省了两样：`gateway` 可以调用全部服务；除 `identity` 外每个服务都向 `identity` 认人。

**已知的互相调用**：`event` 和 `identity`、`event` 和 `profile`。都是单个只读查询或带幂等的写入，不会递归；要拆开的话，前者把邀请码入场改成事件，后者把成员名单的拼装挪到网关。

- **`match` 不能调用 `contact`**：推荐不读取联系方式。
- **运行时也按这张表放行**：每个服务有自己的内部密钥，被调用方只持有各家密钥的哈希，没登记的调用方返回 401。表在 `packages/service-kit/src/callers.ts`。
- **每个容器只拿自己用到的变量**，数据库密码和加密密钥不串门。
- 只需要“某件事发生了”的地方用事件，不用调用。例如首次发布后默认允许被推荐，由 `identity` 订阅 `profile.published`。

现有的跨模块读表这样替换：

| 现在 | 替换为 |
| --- | --- |
| `profile` 查 `event_members`、`contact_grants` 判断访问者身份 | `event` 的“是否同场”、`contact` 的“是否已交换”接口；查不到结果时按最低权限处理 |
| `profile` 和 `event` 查 `messages` 核对本人原话 | `agent` 调工具时把本人原话放进调用信封（第 5.3 节） |
| `profile` 查 `material_chunks` | `material` 的“取可供 AI 使用的文本”接口 |
| `match` 查 `users`、`consents`、`facts` 等 | 现有的 `MatchData` 接口换成 HTTP 实现；召回用自己的 `match_cards` |
| `contact`、`event` 查 `users`、`user_avatars` | `identity` 的批量名片接口，或由网关合并 |
| 办活动时 `event` 改写 `conversations.event_id` | 工具返回 `bind_event`，由 `agent` 更新自己的表 |

## 5. 通信约定

### 5.1 内部 HTTP 接口

- 请求和响应用 zod 定义在 `packages/contracts`，同时生成服务端校验和调用方客户端。**后端改了字段，调用方编译失败。**
- 路径为 `/internal/v1/...`，不对公网开放。破坏性变更新增 `v2`，旧版等调用方迁完再删。
- 每次调用都有超时（默认 2 秒，模型类单独设定）。只有读操作和带幂等键的写操作可以重试。
- 错误沿用现有的 `{ error: { code, message, details, request_id } }`，`request_id` 全程透传。

### 5.2 身份

1. 浏览器只带会话 Cookie。网关向 `identity` 验证会话。
2. 网关签发 60 秒有效的内部令牌：用户编号、年龄段、目标服务。
3. 服务之间调用用各自的服务身份，附上“代表哪个用户”。每个接口声明允许哪些服务调用，未声明的一律拒绝。
4. 权限仍由**拥有数据的服务**判定，网关不替它们放行。`packages/policy` 继续作为共用的判定规则。

### 5.3 AI 工具调用

只有 `agent` 对 LibreChat 暴露 `/mcp/{namespace}`。提供工具的服务在 `/internal/tools` 上实现 `TOOL_INTERNAL`：`list` 报出工具定义，`call` 执行一个工具，入参带用户、对话和轮次，返回结果和要推给前端的卡片；卡片由 `agent` 推进对话。服务不直接写 SSE 流，也不直接改对话。新服务要提供工具，实现这一组接口，再把地址加进 `TOOL_SERVICE_URLS`。

### 5.4 领域事件

- 业务写入和 `outbox` 写入在**同一个事务**里。投递器把它发到 Redis Streams，发送成功后标记 `delivered_at`。
- 至少送达一次。消费者用 `processed_events` 去重。
- **事件只是通知，消费者按编号回读最新状态**，所以乱序到达也不会写错。
- 连续失败 5 次进入死信并告警。`outbox` 保留 7 天，Redis 丢数据时可以重放。

| 事件 | 发布者 | 消费者 |
| --- | --- | --- |
| `profile.published`、`profile.fact.changed`、`profile.withdrawn` | profile | match、identity |
| `consent.changed` | identity | match |
| `event.member.changed`、`event.phase.changed` | event | match |
| `contact.requested`、`contact.resolved`（**新增**） | contact | match（待处理请求上限） |
| `contact.granted`、`contact.revoked` | contact | 暂无，留给通知 |
| `material.status.changed` | material | 暂无，留给通知 |
| `account.deletion_requested` | identity | 其余 6 个业务服务 |
| `account.data_deleted`（**新增**） | 其余 6 个业务服务 | identity |

## 6. 数据

- **一个实例，八个 schema，八个账号**。账号只对自己的 schema 有权限，应用账号不能建表，迁移用单独的账号。
- **去掉跨服务外键**。现在有 21 处外键指向 `users`，其中 16 处跨服务，都改为只存用户编号。原来靠级联删除的数据，改由注销流程处理。
- **不做跨服务事务**。一次操作要改多个服务时，先完成主操作，其余用事件跟进。
- **备份仍是整库一份**，恢复点一致。某个服务以后需要独立扩容，再把它的 schema 迁到单独实例。

各类读取能接受多旧的数据：

| 场景 | 要求 | 做法 |
| --- | --- | --- |
| 撤回事实、关闭“允许用于推荐” | **立即生效** | 展示推荐前向 `profile` 复核；`profile` 复核时查 `identity` 的同意状态 |
| 退出活动、被移出活动 | 立即生效 | 同步查询 `event` |
| 新发布的画像出现在推荐里 | 可以晚几秒 | 事件更新 `match_cards` |
| 姓名、头像更新 | 可以晚几秒 | 短缓存 |

## 7. 关键流程

### 7.1 画像访谈的一轮对话

```mermaid
sequenceDiagram
  participant W as app 工作台
  participant G as gateway
  participant A as agent
  participant L as LibreChat
  participant P as profile
  W->>G: 发送一句话
  G->>A: 内部令牌 + 消息
  A->>A: 加对话锁，存消息，记录本轮
  A->>L: 请求本轮回复
  L->>A: MCP 调用 profile.propose
  A->>P: 工具信封（含本人原话）
  P->>P: 核对引文，写草稿和 outbox
  P-->>A: 结果 + 卡片
  A-->>L: 工具结果
  L-->>A: 回复文字流
  A-->>G: SSE（文字、卡片）
  G-->>W: 原样透传
  A->>A: 存回复、工具审计、用量
```

### 7.2 发布画像与找人

```mermaid
sequenceDiagram
  participant P as profile
  participant B as 事件总线
  participant M as match
  participant E as event
  Note over P,B: 本人点击发布，同时写 outbox
  P-->>B: profile.published
  B-->>M: 通知
  M->>P: 取 match_rank 用途的事实
  M->>M: 更新 match_cards
  Note over M: 之后有人发起找人
  M->>E: 确认读者和候选人都是有效成员
  M->>M: 召回、模型评分、曝光控制
  M->>P: 复核要引用的事实（读者 + match_cite）
  P-->>M: 只返回此刻仍可引用的原文
  M->>M: 记录曝光，生成卡片
```

复核失败或 `profile` 不可用时，**不展示这次推荐**，不拿缓存顶替。

### 7.3 注销账号

```mermaid
sequenceDiagram
  participant U as 本人
  participant I as identity
  participant B as 事件总线
  participant S as 其余 6 个业务服务
  U->>I: 确认注销
  I->>I: 停用账号，删除会话，建 deletion_jobs
  I-->>B: account.deletion_requested
  B-->>S: 各自收到
  S->>S: 删除自己的表和文件（agent 还要删 LibreChat 副本）
  S-->>B: account.data_deleted
  B-->>I: 逐项打勾
  I->>I: 全部完成后删除账号和 Logto 用户
  Note over I: 超期未完成则告警，由运营后台处理
```

用户创建的活动不能随账号直接删除，处理方式见第 12 节。

## 8. 前端

![前端拆分](diagrams/13-frontend.svg)

| 应用 | 内容 | 为什么单独拆 |
| --- | --- | --- |
| **site** | 首页、活动页 `/e/{邀请码}`、画像主页 `/p/{主页地址}`、协议 | 在微信里被打开的第一屏，要快、能被分享预览读取。不加载工作台代码 |
| **app** | 登录、访谈、找人、收件箱、办活动、个人主页 | 登录后使用，交互重。主办方和参与者是同一个账号，共用一个壳，所以不拆成两个应用 |
| **admin** | 内容处置、举报、注销进度、用量 | 权限和用户完全不同。内容审核上线时需要 |

- **不用微前端**（Module Federation 等）。三个应用按路径分流，各自构建和发布，跨应用跳转就是普通链接。
- **画像主页改为服务端渲染**。现在 `/p/[id]` 是浏览器加载后再请求数据，微信首屏和分享预览都吃亏。
- **请求只有一个出口** `packages/api-client`，由契约生成。页面里不再手写 `fetch` 和返回类型。
- **对话历史以服务端为准**，由 `agent` 提供读取接口。`localStorage` 只作缓存。
- **`app-shell.tsx`（9,683 行）按职责拆开**：导航、对话栏、画布容器、菜单、通用组件，并删掉模板自带的演示内容。
- **功能包之间不互相引用**，用 lint 强制。
- 开发预览页 `(dev)` 移到单独的 `apps/devtools`，不进生产包。

## 9. 仓库结构

仍然是一个仓库，各服务独立构建镜像、独立发布。

```
apps/
  site/  app/  admin/  devtools/        前端
  gateway/                              网关与 BFF
services/
  identity/  event/  material/  contact/
  profile/   match/  agent/             每个服务：src/  migrations/  test/  Dockerfile
  parser/                               Python 文档解析（由 apps/parser 移入）
packages/
  contracts/       内部接口、公开接口、事件、工具（由 schema 扩展）
  service-kit/     鉴权、配置校验、错误、日志、追踪、outbox 投递与消费
  api-client/      前端客户端
  policy/  blocks/  ui/  motion/        沿用
```

`service-kit` 只放技术能力，**不放业务规则**，否则又会变成共享的大泥球。CI 强制三条：服务之间不能互相 import；只能访问自己的 schema；契约的破坏性变更必须升版本。

## 10. 部署与运行

- **起步用单机容器**，每个服务一个容器，网关之外都不开放端口。数据库和对象存储建议用托管服务。规模需要时再上容器编排，服务本身不用改。
- **本地开发不用起 8 个进程**：每个服务导出 `createService()`，`pnpm dev` 用一个进程装载全部服务、监听不同端口。现在 Docker 主机只有约 4 GB 可用内存，这一点是必要的。
- **资源估算**（上线前以压测为准）：8 个 Node 进程合计约 2 GB，内存大头是 LibreChat、Logto、parser 和 ClamAV。单机按 16 GB 起步。
- **发布顺序**：先迁移数据库（只做兼容旧版本的改动），再发服务，最后发前端。
- **可观测**：统一的 `request_id` 和链路追踪、每个接口的错误率和耗时、事件积压、死信数、每场活动的模型成本。

某个服务出故障时的表现：

| 故障 | 仍可用 | 受影响 |
| --- | --- | --- |
| match | 访谈、活动、交换联系方式 | 找人暂不可用 |
| agent 或 LibreChat | 活动、画像主页、收件箱、表单建活动 | 所有对话 |
| material | 访谈（纯文字）、找人 | 上传和链接解析 |
| contact | 访谈、找人 | 联系方式不显示；“已交换”身份降为较低权限 |
| profile | 活动、收件箱 | 访谈、画像主页、找人 |
| event | 登录、已公开的画像主页 | 活动、找人、同场可见的内容 |
| identity | 无 | 全站，**可用性要求最高** |
| Redis | 公开页面 | 对话、找人；事件延后，恢复后补投 |

## 11. 迁移路线

现有程序在迁移期间称为 `core`。网关按路径把请求发给 `core` 或新服务，切换和回退都只改路由。

| 步骤 | 做什么 | 完成标准 |
| --- | --- | --- |
| **M0 止血** | 仓库改私有；修好 CI 并设为合并前必过 | `main` 全绿 |
| **M1 打底** | `contracts`、`service-kit`；事件投递跑通；画像只留一套发布数据 | 事件能送达并去重；`profile_snapshots` 停止读写 |
| **M2 网关** | 网关上线，所有请求先原样转给 `core` | 现有端到端流程全部通过 |
| **M3 进程内切边界** | 在 `core` 里按第 4 节替换全部跨模块读表；拆 schema 和数据库账号 | 各模块只用自己的账号，测试仍全部通过 |
| **M4 拆 material、contact** | 依赖少，隔离收益高 | 两个服务独立发布；`match` 的账号读不到联系方式 |
| **M5 拆 match、agent** | `match_cards` 投影、曝光入库、工具信封 | 重启后曝光计数不丢；访谈和找人评测成绩不低于拆分前 |
| **M6 拆 event、profile、identity** | 剩余部分成为独立服务，`core` 下线 | 注销后逐个 schema 核对无残留 |
| **M7 上线准备** | 监控、备份恢复演练、内容审核、300 人压测 | 通过任务 90 的上线检查表 |

- **M3 是关键**：边界问题在一个进程里暴露，修起来最便宜。M3 没完成就拆进程，只会把读表变成大量零碎的网络请求。
- **前端从 M2 之后并行推进**：先 `api-client`，再拆 `site`，再拆 `app-shell`。
- **拆 schema 用 `ALTER TABLE ... SET SCHEMA`**，不搬数据，可以回退。
- M1–M3 期间暂停新功能；M3 之后每个服务可以交给不同会话并行。

### 11.1 进度（2026-12-24）

**2026-12-24 活动运营部分完成。** 现在是十一个业务服务加网关、core、worker。新增 `file`（项目附件）和 `roster`（主办方名单）；主办方统计和导出由 `core` 拼装。每个服务只拿自己的密钥和数据库账号，内部调用按调用方放行。CI 的 `images` 任务会把整套容器启动一遍并经网关访问每个服务。

下面这些没做，需要真实环境或另行决定：部署和 HTTPS、真实 Logto 登录、真实对象存储和 ClamAV 上的上传、监控、备份恢复演练、压测。

**2026-12-24：单进程模式已删除（D63）。** 九个业务服务、网关、core、worker 各是一个进程，compose 只有 `app` 这一个应用 profile；core 不连数据库，只经内部接口拼页面。下表里 2026-12-23 及以前提到的“默认关闭”“`split` profile”“`SERVICES`”是当时的状态。

| 项 | 状态 |
| --- | --- |
| M0 | CI 四项全绿；私有仓库不能设强制检查（需要 GitHub Pro） |
| M1 | 事件投递和去重已实现（默认关闭）；画像只剩一套发布数据。`contracts` 未做 |
| M2 网关 | `apps/gateway` 已实现（默认端口 4200）。2026-12-22 做过整套联调：前端经网关登录（模拟登录服务）、注册、加入活动、交换联系方式均正常；`pnpm e2e` 已进 CI。2026-12-23 用 compose 把网关、core、七个服务和 worker 分开启动实测：模拟登录、画像对话（真实模型）、发布、找人通过；另开一轮（core、材料、网关、解析器）测了文本、PDF、扫描件和照片。**真实 Logto 和浏览器里拆开部署的完整流程仍未验证**。页面拼装仍在 `core` 的 `me` 模块 |
| M3 | 模块间不再直接读写对方的表；推荐链路在代码测试和数据库角色两层读不到联系方式。按服务分 schema 和账号（迁移 0013）：每个服务一个 schema，事件表在 `shared`，跨服务外键已删，各服务角色只碰自己的 schema，拆开后的 `core` 账号读不到任何业务表。**已部署的库迁移后要重跑 roles 脚本** |
| M4 | `SERVICES` 可让进程只开部分模块；后端有镜像和 compose `app` profile。**contact、material、match、agent、profile、identity、event 七个业务服务都可以独立运行**（默认关闭，compose `split` profile）：经内部接口访问其他模块，各用只能读写自己 schema 的数据库角色，match 不连数据库。material 的工具、资料正文和照片，以及 match 的 AI 工具由 core 经内部接口调用。agent 经 `TOOL_INTERNAL` 从其他服务取 AI 工具，LibreChat 的 MCP 地址指向它。办活动对话的待确认修改移到 `event_chat_edits`，不再有跨服务事务。profile 要和 contact、material、agent 一起拆开部署。identity 单独部署时，其余进程经内部接口认人和读写账号资料，`me`（个人主页拼装）仍在 `core`；前端转发要指到网关。event 单独部署时要和 agent 一起拆开，它的 event.* 工具由 agent 经内部接口取，广场图片和海报的对象存储归它。七个都拆开后，`core` 只剩 `me`（个人主页拼装）和访谈头像。match 的会话和曝光计数在 Redis 里，可以多开实例（召回索引和用量统计仍是各实例自己的） |
| 注销删除（原属 M6） | 六个模块各删自己的数据（默认关闭）。未覆盖 LibreChat 副本、Logto 账号、进度核对 |
| M5–M7 | 未开始 |

服务之间只经内部接口和领域事件打交道：契约在 `packages/schema/src/internal.ts`，模块的 `public.ts` 给出本地实现，进程入口用远程客户端。还欠的：内部调用的监控和重试。

**和本文目标的差距（2026-12-23 核对）**：服务拆分和按服务分数据已完成，下面这些还没做。（下文是当时的记录）

- 网关只做转发和限流，不验证会话、不拼装页面（拼装仍在 `core` 的 `me`）。
- `match_cards` 投影、`deletion_jobs` 进度核对、注销时清理 LibreChat 副本和 Logto 账号。
- 监控和报警、备份恢复演练、内容审核、压测（M7）。
- 前端仍是一个应用（第 8 节整节未开始）。
- 活动玩法框架（第 13 节）：当时未开始；现已由 `activity` 服务实现（见 16）。

**代码与镜像（2026-12-22）**：七个服务各是一个工作区包 `services/<名>`，只依赖公共包（`db`、`schema`、`policy`、`service-kit`、`server`），彼此不引用，由 `apps/api/test/architecture.test.ts` 守住。`packages/server` 放应用骨架、对象存储、脱敏、AI 工具形状和远程适配器。`apps/api` 只剩 core：单进程部署时的装配（`src/local/`）、个人主页拼装和注销消费。`apps/Dockerfile` 用 `turbo prune` 为每个服务单独出镜像，CI 的 `images` 任务逐个构建。

## 12. 代价与未定事项

**代价**：多服务意味着更多网络调用、更复杂的排错和部署，数据也不再时刻一致。单场 200–300 人的流量本身不需要微服务，收益主要是边界、安全隔离和并行开发。所以路线设计成**走到 M3、M4 或 M5 都可以停下来**，剩余部分留在 `core` 里照常运行。

**未定**：

1. 部署在哪家境内云，数据库和对象存储是否用托管服务。
2. 主办方注销时，已发布或进行中的活动怎么办：要求先转交，还是平台接管。
3. `admin` 的首版范围，以及内容审核用哪家服务。
4. 运营人员的账号来源：Logto 里单独的组织，还是独立账号。

## 13. 活动扩展（2026-12-22 补充，D58）

产品方确认：活动是后续的升级重点，会增加大量活动类型、活动流程和现场游戏，AI Skill 会大量调用活动接口。所以 `event` 不能按“表单加海报”来设计。

### 13.1 两层结构

| 层 | 管什么 | 变化频率 |
| --- | --- | --- |
| **活动核心** | 活动、成员、角色、邀请码、阶段、广场 | 低 |
| **玩法模块**（破冰游戏、分组、签到任务、投票……） | 自己的配置、状态机、动作和结果 | 高，不断新增 |

新增一种玩法只加一个模块目录和一条注册，**不改** `agent`、`profile`、`match`，也不为每种玩法建一套表。

### 13.2 玩法模块要声明什么

```ts
{
  kind, version,              // 玩法编号和版本；旧场次按创建时的版本运行
  config,                     // zod：主办方能设什么
  state,                      // zod：当前状态
  actions: [{ name, input, roles, humanOnly }],   // 谁能做什么
  view(state, viewer),        // 按访问者身份裁剪后能看到什么
  tools: [...]                // 暴露给 AI 的那部分动作
}
```

通用表：`activities`（场次、玩法、配置、状态、版本号）和 `activity_actions`（只追加的动作记录，带幂等键）。状态由服务端决定，现场多人同时操作时按版本号串行；客户端经 SSE 收更新。

### 13.3 AI 工具按服务注册

- 每个服务提供自己的工具清单（定义、适用模块、谁能用），`agent` 汇总后交给 LibreChat。`agent` 里不写死任何业务工具。
- 清单按当前活动和阶段过滤，避免几十个工具同时给模型。
- 原有规则不变：发布、发放邀请码、交换联系方式，以及任何影响他人的不可撤销操作（`humanOnly`）只能由人在界面上点。
- 玩法的引导话术随工具说明和 `event.get_context` 返回，不为每种玩法改 Skill。

### 13.4 边界

- 玩法结果经事件（`event.activity.changed`）通知别人；`match`、`profile` 不读玩法的表。
- 玩法要用画像信息时，走 `profile` 的接口按用途取，同样受权限和“允许 AI 使用”限制。
- 玩法数量或负载大到影响活动核心时，把玩法部分拆成独立的 `activity` 服务。通用表和模块接口现在就按可拆的方式写。

