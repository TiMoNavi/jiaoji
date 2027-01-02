# 现在的后端长什么样

2026-12-29 按阶段 3 第四轮修订代码核对。交集以办活动为主线。参加者通过报名后就能进场，做画像由本人决定。发布画像才能使用推荐。后端已有 15 个业务服务，其中 14 个有自己的表。`apps/api` 负责拼页面和报表，服务名是 `api`，网关配置里叫 `core`。

本页说明网页请求由谁处理、数据存在哪里、服务之间怎样配合。设计沿革见[微服务架构](13-microservices.md)和[决定记录](10-decisions.md)，第一版逐项要求见[开发步骤与验收](../product/plan.md)，实际跑过的检查见[进度](../progress.md)。

## 整体

图里按用途归组。实线表示页面转发或服务请求，虚线表示要单独开启的开发预览。每个服务可以调用谁，见下方的依赖表。

```mermaid
flowchart TB
  browser["浏览器"] --> app["apps/app 登录应用和统一入口"]
  app --> site["apps/site 公开站"]
  app -.-> preview["apps/devtools 开发预览"]
  app --> gateway["apps/gateway 分发 /api 请求"]
  site --> gateway
  preview --> gateway
  gateway --> api["apps/api 活动首页、个人资料和统计"]
  gateway --> host["办活动<br/>event · share · signup · roster"]
  gateway --> live["现场与通知<br/>activity · notify"]
  gateway --> person["账号与资料<br/>identity · onboarding · profile · material"]
  gateway --> people["推荐与联系<br/>match · contact"]
  gateway --> chat["对话与开关<br/>agent · assistant"]
  live -->|仅 activity| file["file 内部文件服务"]
  person -->|仅 profile| file
```

### 从哪里看页面

[启动脚本](../../apps/app/scripts/zones.mjs)让两个产品站点分别运行。浏览器只需打开应用入口，路径由[应用配置](../../apps/app/next.config.ts)转发。以下端口是本机默认值。

| 目录 | 本机端口 | 职责 |
| --- | --- | --- |
| [apps/app](../../apps/app) | 3000 | 登录、注册、活动列表、主办方、签到、访谈、发现、对话找人和收件箱等 15 个产品页面 |
| [apps/site](../../apps/site) | 3101 | 公开首页、隐私、条款、活动邀请 `/e/:code`、个人主页 `/p/:id` 共 5 页。静态资源走 `/site-assets` |
| [apps/devtools](../../apps/devtools/next.config.ts) | 3102 | 仅在开发模式显式设 `JIAOJI_ENABLE_PREVIEW=1` 时启动并转发预览。正式构建关闭预览页、样例媒体和预览资源 |

前端请求集中在 [packages/api-client](../../packages/api-client/src)。`API_ORIGIN` 指向网关，默认端口 4200。`SITE_SERVICE_ORIGIN` 指向公开站进程，`SITE_ORIGIN` 用于对外分享地址。[功能包](../../packages/features)按活动、现场板块、画像、找人、联系和收件箱分开，公共会话与页面工具放在 [web-kit](../../packages/web-kit)，[架构检查](../../scripts/architecture/boundaries.mjs)限制功能包互相引用。

**阶段 2A** 把原有的 19 个产品页面拆到两个站点。**阶段 2B** 已在现有页面接入邀请回跳、访谈资料选择、发布范围、旧对话权限复核和分享预览。后台按[实际可执行的权限](10-decisions.md)判断会场、开放时间和队伍缺口，推荐详情与反馈复验原批次。**阶段 3** 新增 `/discover`。五段活动主页按本人资格和时段提供入口，队伍缺口和对话可以回到原场。个人说明书有手机、电脑、匿名分享和同版下载四个阅读场景。[停点 3 第三轮](../phase-3/revision-3.md)列出操作和验证边界。

## 网关把请求送到哪里

[网关](../../apps/gateway/src/app.ts)只转发 `/api/*`，自行响应 `/healthz`，不向网页开放 `/internal/*` 和 `/mcp`。网关去掉客户端传来的内部请求头，分配请求编号。表内路径省略 `/api`，展示常用入口。[分发规则](../../apps/gateway/src/routes.ts)先认具体路径，再看前缀。未命中规则或未配置对应地址时，网关交给 `api`。它只处理自己注册的路径。

| 归属 | 常用入口 | 谁处理什么 |
| --- | --- | --- |
| [api](../../apps/api/src/app.ts) | `/events/:id/home`、`/me`、`/profiles/:handle`、`/avatars/:handle`、`/reports/events/:id` | 活动首页、个人摘要、头像、本人联系渠道、统计和 CSV 导出。撤回发布的 `DELETE /me/profile` 也从这里进入 |
| [event](../../services/event/src) | `/events` 和活动下的 `setup`、`publish`、`code`、`phases`、`posts`、`photos`、`content-reports` | 建场、复制、发布、换码、时段、广场、公告、相册和相关举报 |
| [share](../../services/share/src) | `/invites/:code`、`/invites/:code/poster/:posterId`、`/events/:id/poster` | 活动邀请和海报。个人主页分享走公开站和画像服务 |
| [signup](../../services/signup/src) | `/invites/:code/join`、`/invites/:code/people`、`/events/:id/members`、`/events/:id/leave` | 报名、审批、成员、职责、退出和移出 |
| [roster](../../services/roster/src) | `/events/:id/roster`、`/events/:id/roster/form`、`/roster/lookup`、`/roster/claim` | 名单、核验、认领、报名题和答卷 |
| [activity](../../services/activity/src) | `/events/:id/activities` 及子路径 | 日程、签到、组队、项目看板、比赛、打卡、抽奖，以及队伍和作品举报、项目附件、活动评价 |
| [notify](../../services/notify/src) | `/events/:eventId/notifications` 及子路径 | 本场站内通知、已读进度、打开前复核去向 |
| [identity](../../services/identity/src) | `/auth`、`/account` | 登录、注册、会话、账号资料、授权和注销 |
| [onboarding](../../services/onboarding/src) | `/me/onboarding` | 进场资料的保存和读取。报名资格和画像发布分别检查 |
| [material](../../services/material/src) | `/materials` 及子路径 | 本人上传的材料、提交的链接、解析结果和照片说明 |
| [profile](../../services/profile/src) | `/me/profile/*`、`/profiles/:handle/page`、`/profiles/:handle/media/:mediaId` | 快填、草稿、访谈、照片、预览、核对经历短句、发布、按读者提供主页和图片 |
| [match](../../services/match/src) | `/match/events/:eventId` 下的 `needs`、`discover`、`planet`、`teams/:board/:team/people` 和反馈接口，另有 `/match/people/:id`、`/match/exposure` | 本场需要、发现、星球名单及复核、队伍找人、人物详情、曝光控制、见面和分享反馈 |
| [contact](../../services/contact/src) | `/contacts/requests`、`/contacts/inbox` | 申请、补句、撤回、暂放、一次同意成为好友，按双方授权交付联系方式 |
| [assistant](../../services/assistant/src) | `/assistants/events/:eventId` 及子路径 | 管理者设置本场助手能做什么 |
| [agent](../../services/agent/src) | `/conversations/:id` 下的 `access`、`turns`、`stream`、`skills` 及 `/conversations/drafts/` 下的 `application`、`stories` | 重新核验对话和图表权限，发送和接收消息。独立起草申请理由与经历短句，没有发送申请或发布画像的能力 |
| [file](../../services/file/src) | 仅内部接口 | 由 `activity` 核对项目附件权限，由 `profile` 核对画像照片权限，文件服务管理存取与检查 |

**本人预览和写入。** `GET /me/profile/draft` 和 `GET /account/consents` 返回本人的 `owner_id`。新版页面在 `POST /conversations/drafts/stories`、`POST /me/profile/publish`、`PATCH /account/consents/match` 带上这个编号。它只用来核对预览与当前登录是否同一人。账号冲突返回 409，服务不会按提交的编号代别人操作。推荐设置写入成功返回 204 空响应。旧请求没有这个字段时继续要求本人登录，缺少跨窗核对。起草只把已核准的经历原文交给模型，不把这个编号交给模型。见 [D122](10-decisions.md)。

## 各服务的表和对外依赖

每行列出一个服务能调用的内部接口和自己管理的表。表名取自各服务的 `src/db.ts` 及其导出的表定义。比如 `event` 把入场交给 `signup`，因此 `event_members` 属于 `signup`。两处 `feedback_totals` 分别归 `activity` 和 `match`。按调用方和目标计，内部调用清单共 71 项，其中 2 项通向工具接口。

| 调用方 | 可以直接调用 | 自己的业务表 |
| --- | --- | --- |
| `api` | `activity`、`agent`、`assistant`、`contact`、`event`、`identity`、`match`、`material`、`notify`、`profile`、`roster`、`signup` | 无 |
| `event` | `activity`、`agent`、`identity`、`roster`、`signup` | `event_chat_edits`、`event_post_comments`、`event_post_images`、`event_post_likes`、`event_post_reports`、`event_posts`、`event_profiles`、`events`、`issued_invite_codes`、`join_checks` |
| `share` | `event`、`identity`、`signup` | 无 |
| `signup` | `event`、`identity`、`profile`、`roster` | `event_members` |
| `roster` | `event`、`identity`、`onboarding`、`signup` | `access_log`、`claim_reservations`、`entries`、`registration_answers`、`registration_checks`、`registration_clearances`、`registration_forms`、`roster_totals`、`rosters`、`student_applications` |
| `activity` | `event`、`file`、`identity`、`profile`、`signup` | `activities`、`activity_actions`、`activity_feedback`、`content_reports`、`feedback_totals` |
| `notify` | `activity`、`contact`、`event`、`identity`、`signup` | `delivery_queue`、`notifications` |
| `identity` | `signup` | `consents`、`handle_redirects`、`identities`、`identity_flows`、`identity_rate_limits`、`identity_sessions`、`user_avatars`、`users` |
| `onboarding` | `identity` | `onboarding_profiles` |
| `material` | `identity` | `link_snapshots`、`material_chunks`、`material_redactions`、`materials`、`media` |
| `profile` | `agent`、`contact`、`event`、`file`、`identity`、`material`、`signup` | `builder_sessions`、`fact_revisions`、`facts`、`layouts`、`profile_heads`、`profile_snapshots`、`publications` |
| `match` | `activity`、`contact`、`event`、`identity`、`profile`、`roster`、`signup` | `feedback_totals`、`match_picks`、`meeting_feedback`、`model_calls`、`need_totals`、`needs`、`sharing_feedback` |
| `contact` | `event`、`identity`、`match`、`signup` | `contact_access_log`、`contact_channels`、`contact_grants`、`contact_qr_codes`、`introduction_totals` |
| `assistant` | `activity`、`identity`、`profile`、`signup`、`tools` | `assistants`、`capability_calls` |
| `agent` | `assistant`、`event`、`identity`、`match`、`profile`、`tools` | `agent_runs`、`conversations`、`messages`、`runtime_agents`、`tool_calls` |
| `file` | `identity` | `files`、`profile_media` |

[调用清单](../../packages/service-kit/src/callers.ts)规定哪些服务可以通信。[内部请求](../../packages/service-kit/src/internal.ts)使用 `POST /internal/服务名/方法名`，正式进程核对调用方身份，部分方法还有单独的授权范围。双方按[共同约定](../../packages/schema/src/internal)检查数据。默认超时为 5 秒，可按方法调整。查询遇到短暂故障可以重试，写入默认不自动重发。

- `tools` 代表一组工具接口。`agent` 和 `assistant` 可以通过它访问 `api`、`profile`、`event`、`activity`、`match`、`material` 提供的工具。工具权限和业务接口权限分开。LibreChat 调用的 `/mcp` 在 [agent](../../services/agent/src/main.ts)。
- `match` 和 `contact` 双向核验。推荐只能从[联系接口](../../packages/schema/src/internal/contact.ts)核对积压数量、介绍或见面的来源，取不到联系渠道和介绍正文。联系服务可向推荐服务核实一份推荐属于哪场活动、哪两个人。
- `notify` 通过事件接收通知请求。表中列出的依赖主要用于认人、核对收件资格和检查目标是否仍可打开。发通知的业务服务不用同步等待收件箱写入。`notify` 用 `contact.availableIntroductions` 批量核对本场当前收件人仍能处理的请求。默认 5 分钟内合成一条，只按有效请求计数。

## 一次报名怎么走

登录或注册后，[页面回跳](../../packages/web-kit/src/lib/session.ts)保留可核实的目的地。带活动邀请时回到对应场次，未指定时去活动列表。下图是参加者确认普通报名、需要核对题版并成功提交的路径。已有有效申请时直接返回当前状态。

```mermaid
sequenceDiagram
  participant W as 页面
  participant G as gateway
  participant S as signup
  participant I as identity
  participant E as event
  participant R as roster
  W->>G: POST /api/invites/邀请码/join
  G->>S: 转发报名请求
  S->>I: 核对当前登录会话
  I-->>S: 本人编号
  S->>E: beginJoin 核对邀请码和入场规则
  E-->>S: 当前活动、规则和本次核对编号
  S->>S: 按场次加锁，查成员和名额后释放锁
  S->>R: beginRegistration 核对本场必答题
  R-->>S: 合格人编号和本次核对编号
  S->>S: 重新加锁，复核后写入成员与事件
  S->>R: finishRegistration 解除题版保护
  S->>E: finishJoin 结束本次核对
  S-->>G: active 已入场或 pending 待审
  G-->>W: 返回本人状态
```

- [报名](../../services/signup/src/service/enrollment.ts)核对暂停、截止、容量和移出状态。仅限名单的活动不走普通加入。待审者只能看本人进度和允许公开的资料。拒绝后可以重新申请，移出后须由管理者放回。从审批改为直接加入时，[按申请顺序放行](../../services/signup/src/service/pending.ts)仍符合条件的人，满员即停，缺必答项的人保留原申请。
- [报名题](../../services/roster/src/forms)在手机整屏逐步填写，主要操作留在底部。用“保存并退出”存草稿，最终提交按题版保存。本人核对后才能使用名单预填。旧题默认只给主办方。另设联系方式题必须写清用途，是否给出由本人选。复用接口只给本人本场或上一场有效答卷里明确映射的身份和技能。报名答卷与画像草稿分别保存。管理者只能看本场已交答卷。[资格核对](../../services/signup/src/service/registration.ts)只传编号，不传答案。缺必填项时先补答，核验服务不可用时稍后重试。报名侧限时 30 秒，题版保护最长 60 秒。
- [名单](../../services/roster/src/service)分为只填资料和直通。只填资料不会授予职责或自动入场。直通可越过普通报名的暂停、截止和容量限制，仍检查必答题、移出和活动结束。只填学号时可以多人分别申请同一行，主办方核对本人回执后选定申请，先提交的人不能占住这一行。

### 活动里谁能做什么

[角色规则](../../packages/policy/src/index.ts)区分创建者、管理和现场权限。身份按场次和当次入场核对，离场或移出后再回来，原职责和比赛任命不会自动恢复。

| 身份 | 可以做的事和边界 |
| --- | --- |
| 创建者 | 正式发布、复制、结束、删除活动、任免管理员。不能退出自己创建的活动 |
| 管理员 | 协助改场、管理板块、审批、看名单、导出、设置其他职责和助手开关，不能任免或移出管理员 |
| 工作人员 | 按现场权限补签和确认任务。单凭这项职责不能看报名答卷和导出名单 |
| 成员、嘉宾、评委 | 按板块规则参与活动。嘉宾没有额外管理权。只有被指定到某场比赛的评委可在评分窗口内打分，不能给自己打分 |

## 进场后会发生什么

- **活动主页**由 [api](../../apps/api/src/home) 先查入场状态，向 `event` 取当前时段，再向 `activity`、`profile`、`notify` 取本人进度、画像状态和通知。按需再问 `assistant` 与 `contact`。返回前复核身份和时段。六种模板沿用活动档案里的 [phases](../../services/event/src/defaults.ts)，旧场保留原档案，管理者确认后才升级。切段改变行动建议，不能替人取得权限。参加者只看到主办方已开启的板块，还没到时间的会注明何时开放。休闲局破冰进入双人问答，回答只在现场口头交流。
- **画像与分享**沿用本人发布版，参加下一场活动不用重做。第一步可提交材料、填简短资料或跳过材料。[访谈](../../services/agent/src/interview-materials.ts)通过 `profile` 复核本人本轮选中的材料。照片须经过处理和审核，[发布前](../../services/profile/src/service/photo-approval.ts)重新核对本人、用途和当前引用。发布前可逐条核对不超过 20 字的经历短句。确认后只附在发布版本上，不改原文。每次发布单独选择是否公开，未勾选时不向场外开放。读者还受每条事实的受众和用途限制。[分享首个响应](../../apps/site/lib/profile-preview.ts)匿名读取公开版，生成名字、简介和预览图，缺头像时使用既有默认图。读不到公开版时只给通用预览。[导出](../../packages/features/profile/src/save-card.ts)保存前重读本人同一公开版本，排除本场需要。长图默认附上本人的分享用联系方式和主页二维码，两项可分别去掉。只有本人看过成品后才能保存或调起分享。二维码打开的是匿名版。同场、公开、预览和长图沿用原版说明书。阅读区宽度至少 600 像素时使用 868 宽的纸面，正文宽 820。小屏改用 456 宽的纸面，保留图文左右位置和浏览器双指缩放。下载取公开版，输出 1080 像素宽、随内容加长的 PNG。没有作品、经历或照片时不空出相应栏目。
- **活动助手和推荐**从活动主页进入 `/find`。本场开放问答时，未发布画像也能问日程。发布后若找人和问答都开放，就能在同一段对话里问日程、找人、看图表。此前仅有问答权限的历史和可找人的会话使用不同编号，不混用权限。刷卡、对话和队伍入口核对本场资格与授权。候选人在场、已发布、同意被推荐并满足当前条件才可见。词没对上会影响顺序，不能把人提前删掉。`/discover` 刷卡不调模型，理由不超过 30 字。点云朵时才提问，普通问题以 80 字为限。进入星球可以继续提问，简卡外单列理由。点头像或卡片时先保留已有内容，核对通过才交付完整画像。失去资格时收回。
- **图表**由 `ui.show_skills` 选择个人、双方或全场。助手只接收和读者同范围且允许引用的内容与计数。按原话核对结论，数字不符时用程序核准的数量。恢复结论时根据当前读者、会话、活动和授权重查。个人和对照逐项按事实去重，实心代表做过，空心代表本人自述。全场另查名单权限，按不同成员计数，最多列 60 项。点开看来源，不打分。
- **星球名单**走 [GET /match/events/:eventId/planet](../../services/match/src/discovery/planet.ts)。普通参加者须有本场名单查看权，名单中还要逐个核对推荐资格。每批最多 24 位，只交付人名、允许的头像和必要编号。点开前用 `review` 复验本批编号，失败时收起相应资料，复验不新增曝光。名单关闭时显示匿名光点并说明原因。
- **本场需要**由本人按场次管理。论坛默认只用于推荐，其他模板默认本场成员可见。活动里的说明书只显示获准展示的需要。对方的需要仅用于推荐时，只说对方能提供的帮助。默认对话曝光每人每小时 3 次、每天 12 次，发现单独轮换。未处理申请总数达到 `MATCH_PENDING_LIMIT`（默认 20）时暂停新增人选展示。
- **加好友**时右滑或点“想认识”先开窗。[申请话题](../../services/match/src/discovery/application-topics.ts)从双方允许彼此看到和引用的内容中挑选。有对应经历的本场需要最多选两项，另留一个认识选项。只在本人填写且匹配时自动起草。选定编号和版本在起草前后复核。本人能手写，点击发送才送达。对方已申请时读原理由，消息或刷卡点一次同意就成为好友。同场还可从个人主页发起。底栏的“看联系方式”回到正文，任何一方都能解除。
- **联系栏**同时用于公开主页与活动里打开的完整画像。页面服务确认当前发布版及活动身份，[联系服务](../../services/contact/src/panel.ts)逐项筛选可见范围，再复核同一版本。本人专属项不对他人返回。锁定项只有种类。获准的图片也要凭短时凭据再次核验，禁止缓存。每个图片种类在 `contact.contact_qr_codes` 中独占一条记录。旧图原样迁移，首次设置前保留仅本人权限。图片与文字由同一份[种类说明](../../packages/schema/src/contact-methods.ts)驱动。推荐和模型读不到联系资料。长图保留公开主页码，不导出联系图片。
- [联系服务](../../services/contact/src/limits.ts)按上海自然日计算每日发送数。`CONTACT_DAILY_REQUEST_LIMIT` 默认每人每场 20 次。补句只可一次，撤回不返还当日额度。同场同向撤回后 `CONTACT_WITHDRAW_RESEND_LIMIT` 默认允许重发一次。关闭申请窗、幂等重试、自动清理不算主动撤回。旧记录里没有决定时间的不追溯。
- **结束和回顾**按活动实际结束时间判断。停止新增报名和本场新介绍，普通签到、打卡和开奖关闭。授权补录、日程收藏和仍在窗口内的评分另行判断。撤下队伍的原队员仍可自行退出。公布前按有效成员核算项目、选票和评分，公布后保留当时名次。活动评价归 `activity`，见面反馈和分享意愿归 `match`。管理者可在[报表](../../apps/api/src/reports)查看汇总，导出获准的对账列。

## 数据和基础设施

[本机 Compose](../../infra/compose.yaml)把后端列在 `app` 配置组，前端由独立的 Next 进程运行。后台任务各有开关。以站内通知为例，业务保存成功时只需在同一笔事务里登记事件，收件箱随后独立处理。

```mermaid
flowchart LR
  source["业务服务"] --> outbox["shared.outbox"]
  outbox --> relay["worker 转发"]
  relay --> stream["Redis Streams"]
  stream --> notify["notify 核对收件人"]
  notify --> inbox["投递队列和通知"]
```

| 组件 | 实际用途和条件 |
| --- | --- |
| PostgreSQL | [迁移顺序](../../packages/db/src/migrations.ts)为冻结的 `packages/db/migrations`、公共变更 `packages/db/changes`、14 个服务各自的 `migrations`。共 70 张业务表，另有 `shared.outbox` 和 `shared.processed_events`。单库按服务分 schema，也可分别配置数据库 |
| 数据库角色 | [角色配置](../../packages/db/src/roles.ts)为有表的服务分别定义 `jiaoji_服务名` 角色。服务读写自己的表和共享去重表。`activity`、`contact`、`event`、`identity`、`material`、`profile`、`signup` 另有发件箱写权限。`api`、`share` 和网关没有自己的业务表 |
| Redis | 限流、对话消息流、推荐曝光与轮换、刷新队列、材料任务、服务间事件。推荐记录和反馈仍由 `match` 写入自己的数据库 |
| [worker](../../apps/worker/src) | 设置 `EVENT_RELAY_ENABLED=1` 后，从[各库发件箱](../../apps/worker/src/outbox-sources.ts)向 Redis Streams 转发事件，也把到期的推荐刷新任务交给 `match`。接收方须设置 `EVENT_CONSUMERS_ENABLED=1`。`notify` 在自己库里去重和补发 |
| 上传与解析 | `event`、`share`、`material`、`file` 使用兼容 S3 的对象存储，本机用 SeaweedFS。项目附件要经过扫描。本机 `files` 可启用 ClamAV，`parser` 可启用 [Python 解析器](../../apps/parser)和 ClamAV |
| [材料任务](../../apps/worker/src/materials/index.ts) | 设置 `MATERIAL_WORKER_ENABLED=1` 才处理材料队列。该进程沿用同一个数据库连接读取材料和身份信息。材料解析在分库条件下仍待验证 |
| 登录和 AI | `identity` 对接 Logto。`agent` 接 LibreChat，后者使用 MongoDB。活动起草、找人、申请理由和经历短句按配置调用 DeepSeek。照片说明按配置使用视觉服务、DeepSeek 或占位说明 |

[活动服务](../../services/event/src/main.ts)还负责定时切段和登记导出提醒。活动结束满 30 天时，[推荐服务](../../services/match/src/retention/due.ts)复核结束时间、保存匿名汇总、清理本场需要和推荐明细，再请名单服务保留匿名人数、清理名单和答卷。[对话服务](../../services/agent/src/retention/index.ts)向活动服务复核结束时间，按场清理到期的找人记录。[联系服务](../../services/contact/src/retention.ts)汇总介绍次数，保留已同意且未撤回的独立联系方式授权，解除其与该场活动的关联。三处任务各自重试，不能假定同一刻全部完成。本人注销另行处理。

## 怎样核对

- 前端分站与预览可查[正式构建检查](../../apps/app/test/pages/production.mjs)和[浏览器测试说明](../../apps/app/test/pages/README.md)。页面基线使用虚构数据和模拟请求。
- [测试专用的本地装配](../../apps/api/test/support/local)允许多个模块在同一进程配合，正式进程按服务分别启动。进程和路由可查[服务装配](../../apps/api/test/service-wiring.test.ts)、[模块边界](../../apps/api/test/architecture.test.ts)、[网关分发](../../apps/gateway/test/gateway.test.ts)和[迁移测试](../../apps/api/test/migrations.test.ts)。新增服务按[扩展指南](15-extending.md)办理。
- 业务边界可查[报名与放回](../../apps/api/test/signup-admission.test.ts)、[学号核验](../../services/roster/test/student-applications.test.ts)、[角色](../../apps/api/test/role-boundaries.test.ts)、[主页](../../apps/api/test/member-home-access.test.ts)、[分享](../../apps/site/test/share.test.ts)、[发现](../../services/match/test/discovery.test.ts)、[旧对话](../../services/agent/test/access.test.ts)、[联系](../../services/contact/test/exchange.test.ts)、[通知重投](../../services/notify/test/redis.test.ts)和[导出](../../apps/api/test/reports-reconciliation.test.ts)。更多例子见[能力对照](../phase-2/capabilities.md)。
- [本机联调](../../scripts/e2e/services.mjs)分进程启动网关、`api`、业务服务和 `worker`，接专用 PostgreSQL 与 Redis。登录使用[模拟身份服务](../../scripts/e2e/mock-oidc.mjs)。[流程脚本](../../scripts/e2e/scenario.mjs)核对接口行为，未接真实对象存储、解析器、LibreChat 或 DeepSeek。不能用这组结果认定真实登录、文件上传解析、模型效果、现场并发容量或线上部署已验收。
