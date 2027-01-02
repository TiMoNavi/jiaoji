# 现在的后端长什么样

2026-12-30 按阶段 3B 的服务合并和扩展改动更新。活动是主线。报名通过就能入场，画像由本人选择是否发布，找人推荐需要已发布画像。后端有七个业务进程，保留十五个原模块。入口承担转发和页面拼装，不能连接数据库。见[服务合并验收](../phase-3b/services.md)、[扩展标准](21-extension-standard.md)、[设计依据](13-microservices.md)、[决定记录](10-decisions.md)、[产品规划](../product/plan.md)和[验证进度](../progress.md)。

## 整体

实线表示同步请求，虚线表示可选组件或后台工作。图里只展示主要路径。业务进程间的完整调用方向见下方“各服务的表和对外依赖”。

~~~mermaid
flowchart TB
  browser[浏览器] --> app[登录应用和公开站]
  app --> entry[4200 统一入口]
  entry --> identity[账号]
  entry --> file[文件]
  entry --> event[活动]
  entry --> contact[联系方式]
  entry --> profile[画像]
  entry --> match[找人]
  entry --> agent[对话]
  agent --> LibreChat
  file -.-> parser[文档解析]
  worker[后台任务] -.-> Redis
~~~

### 浏览器入口

[启动脚本](../../apps/app/scripts/zones.mjs)让两个产品站点分别运行。浏览器只需打开应用入口，路径由[应用配置](../../apps/app/next.config.ts)转发。以下端口是本机默认值。

| 目录 | 本机端口 | 职责 |
| --- | --- | --- |
| [apps/app](../../apps/app) | 3000 | 登录、注册、活动列表、主办方、签到、访谈、发现、对话找人和收件箱等 15 个产品页面 |
| [apps/site](../../apps/site) | 3101 | 公开首页、隐私、条款、活动邀请 `/e/:code`、个人主页 `/p/:id` 共 5 页。静态资源走 `/site-assets` |
| [apps/devtools](../../apps/devtools/next.config.ts) | 3102 | 仅在开发模式显式设 `JIAOJI_ENABLE_PREVIEW=1` 时启动并转发预览。正式构建关闭预览页、样例媒体和预览资源 |
| [scripts/window](../../scripts/window/server.mjs) | 4873 | 隔离窗口仅支持本机 HTTP。按主站实际地址另行启动，例如 `node scripts/window/server.mjs http://localhost:3000`。仅供指定主站嵌入 |

前端请求集中在 [packages/api-client](../../packages/api-client/src)。`API_ORIGIN` 指向网关，默认端口 4200。`SITE_SERVICE_ORIGIN` 指向公开站进程，`SITE_ORIGIN` 用于对外分享地址。[功能包](../../packages/features)按活动、现场板块、画像、找人、联系和收件箱分开，公共会话与页面工具放在 [web-kit](../../packages/web-kit)，[架构检查](../../scripts/architecture/boundaries.mjs)限制功能包互相引用。

**阶段 2A** 把原有的 19 个产品页面拆到两个站点。**阶段 2B** 已在现有页面接入邀请回跳、访谈资料选择、发布范围、旧对话权限复核和分享预览。后台按[实际可执行的权限](10-decisions.md)判断会场、开放时间和队伍缺口，推荐详情与反馈复验原批次。**阶段 3** 新增 `/discover`。活动主页按本人资格和当前步骤提供入口，队伍缺口和对话可以回到原场。个人说明书有手机、电脑、匿名分享和同版下载四个阅读场景。[停点 3 第三轮](../phase-3/revision-3.md)列出操作和验证边界。

## 网关把请求送到哪里

[统一入口](../../apps/api/src/index.ts)默认监听 4200，提供存活检查 `/healthz` 和就绪检查 `/readyz`。[网关](../../apps/gateway/src/app.ts)只转发 `/api/*`，不向网页开放 `/internal/*` 和 `/mcp`。网关去掉客户端传来的内部请求头，分配请求编号。入口内还直接处理两种名单的读取、带邀请码注册后的报名、发送好友申请、读取和打开通知。表内路径省略 `/api`，展示常用入口。[分发规则](../../apps/gateway/src/routes.ts)先认具体路径，再看前缀。请求在入口内拼装或转交给归属模块的宿主。只有已注册的路径会处理。

| 归属 | 常用入口 | 谁处理什么 |
| --- | --- | --- |
| [api](../../apps/api/src/app.ts) | `/events/:id/home`、`/me`、`/profiles/:handle`、`/avatars/:handle`、`/reports/events/:id` | 活动首页、名单读取、通知核验、发送好友申请、个人摘要、头像、本人联系渠道、统计和 CSV 导出。撤回发布的 `DELETE /me/profile` 也从这里进入 |
| [event](../../services/event/src) | `/events`、`/events/ai-draft` 和活动下的 `setup`、`publish`、`code`、`phases`、`updates`、`posts`、`photos`、`content-reports` | 建场、起草、复制、发布、换码、步骤、后台即时更新、广场、公告、相册和相关举报 |
| [share](../../services/share/src) | `/invites/:code`、`/invites/:code/poster/:posterId`、`/events/:id/poster` | 活动邀请和海报。个人主页分享走公开站和画像服务 |
| [signup](../../services/signup/src) | `/invites/:code/join`、`/events/:id/members`、`/events/:id/leave` | 报名、审批、成员写操作、职责、退出和移出 |
| [roster](../../services/roster/src) | `/events/:id/roster`、`/events/:id/roster/form`、`/roster/lookup`、`/roster/claim` | 名单、核验、认领、报名题和答卷 |
| [activity](../../services/activity/src) | `/events/:id/activities` 及子路径 | 现场板块的设置、参与和查询，含通用板块、隔离窗口、队伍和作品举报、项目附件及活动评价 |
| [notify](../../services/notify/src) | `/events/:eventId/notifications` 及子路径 | 保留已读写入口，读取与打开由入口拼装后复核 |
| [identity](../../services/identity/src) | `/auth`、`/account` | 登录、注册、会话、账号资料、授权和注销 |
| [onboarding](../../services/onboarding/src) | `/me/onboarding` | 进场资料的保存和读取。报名资格和画像发布分别检查 |
| [material](../../services/material/src) | `/materials` 及子路径 | 本人上传的材料、提交的链接、解析结果和照片说明 |
| [profile](../../services/profile/src) | `/me/profile/*`、`/profiles/:handle/page`、`/profiles/:handle/media/:mediaId` | 快填、草稿、访谈、照片、预览、核对经历短句、发布、按读者提供主页和图片 |
| [match](../../services/match/src) | `/match/events/:eventId` 下的 `needs`、`discover`、`planet`、`teams/:board/:team/people` 和反馈接口，另有 `/match/people/:id`、`/match/exposure` | 本场需要、发现、星球名单及复核、队伍找人、人物详情、曝光控制、见面和分享反馈 |
| [contact](../../services/contact/src) | `/contacts/requests`、`/contacts/inbox` | 申请读取、补句、撤回、暂放、一次同意成为好友，按双方授权交付联系方式 |
| [assistant](../../services/assistant/src) | `/assistants/events/:eventId` 及子路径 | 管理者逐项设置本场助手能读什么、能做什么 |
| [agent](../../services/agent/src) | `/conversations/:id` 下的 `access`、`turns`、`stream`、`skills` 及 `/conversations/drafts/` 下的 `application`、`stories`、`compose` | 接手建场、活动预览和确认的会话入口，重新核验对话和图表权限，发送和接收消息。可起草申请理由、经历短句和活动、团队、项目文案，不能代发申请或发布画像 |
| [file](../../services/file/src) | 仅内部接口 | 由 `activity` 核对项目附件权限，由 `profile` 核对画像照片权限，文件服务管理存取与检查 |

**本人预览和写入。** `GET /me/profile/draft` 和 `GET /account/consents` 返回本人的 `owner_id`。新版页面在 `POST /conversations/drafts/stories`、`POST /me/profile/publish`、`PATCH /account/consents/match` 带上这个编号。它只用来核对预览与当前登录是否同一人。账号冲突返回 409，服务不会按提交的编号代别人操作。推荐设置写入成功返回 204 空响应。旧请求没有这个字段时继续要求本人登录，缺少跨窗核对。起草只把已核准的经历原文交给模型，不把这个编号交给模型。见 [D122](10-decisions.md)。

## 各服务的表和对外依赖

[进程分组和默认端口](../../packages/schema/src/service-groups.ts)与 [Compose](../../infra/compose.yaml) 的容器内地址一致。表中每一行只允许调用排在它前面的进程，共 18 个方向。宿主机只映射部分端口，浏览器统一走入口。

| 进程 | 模块 | 可同步调用的业务进程 |
| --- | --- | --- |
| 账号 4002 | identity、onboarding | 无 |
| 文件 4011 | file、material | 账号 |
| 活动 4008 | event、signup、roster、share、activity、notify | 账号、文件 |
| 联系方式 4003 | contact | 账号、活动 |
| 画像 4007 | profile | 账号、文件、活动、联系方式 |
| 找人 4005 | match | 账号、活动、联系方式、画像 |
| 对话 4006 | agent、assistant | 账号、文件、活动、画像、找人 |

入口可以访问七个进程。方法按[白名单](../../packages/service-kit/src/callers.ts)单独放行。只有对话进程可以调用跨进程工具，提供方为 `event`、`activity`、`material`、`profile` 和 `match` 五个模块。头像预览在对话组核对本人，不再从对话服务调回入口。跨进程仍请求各模块的内部地址。写入不自动重发。原模块只通过公开函数协作，即使共用账号也不得读写另一模块的表。

| 模块 | 所在进程 | 原分区内的业务表 |
| --- | --- | --- |
| `event` | `event` | `event_chat_edits`、`event_post_comments`、`event_post_images`、`event_post_likes`、`event_post_reports`、`event_posts`、`event_profiles`、`events`、`issued_invite_codes` |
| `share` | `event` | 无 |
| `signup` | `event` | `event_members` |
| `roster` | `event` | `access_log`、`entries`、`registration_answers`、`registration_clearances`、`registration_forms`、`roster_totals`、`rosters`、`student_applications` |
| `activity` | `event` | `activities`、`activity_actions`、`activity_feedback`、`content_reports`、`draft_budgets`、`feedback_totals` |
| `notify` | `event` | `delivery_queue`、`notifications` |
| `identity` | `identity` | `consents`、`handle_redirects`、`identities`、`identity_flows`、`identity_rate_limits`、`identity_sessions`、`user_avatars`、`users` |
| `onboarding` | `identity` | `onboarding_profiles` |
| `material` | `file` | `link_snapshots`、`material_chunks`、`material_redactions`、`materials`、`media` |
| `profile` | `profile` | `builder_sessions`、`fact_revisions`、`facts`、`layouts`、`profile_heads`、`profile_snapshots`、`publications` |
| `match` | `match` | `feedback_totals`、`match_picks`、`meeting_feedback`、`model_calls`、`need_totals`、`needs`、`sharing_feedback` |
| `contact` | `contact` | `contact_access_log`、`contact_channels`、`contact_grants`、`contact_qr_codes`、`introduction_totals` |
| `assistant` | `agent` | `assistants`、`capability_calls` |
| `agent` | `agent` | `agent_runs`、`conversations`、`messages`、`runtime_agents`、`tool_calls` |
| `file` | `file` | `files`、`profile_media` |

- 名单只在入口补齐发布标记。管理者和场内读者可以看到已发布标记。场外读者只能看到同时同意公开的成员，查不到许可时不展示。找人只为当前可读的项目作者和本人核对发布状态，入场编号已变的许可不能沿用。
- 申请由入口提交。找人只接收本人、本场、目标和推荐记录四个编号。联系方式模块复核双方当次入场。重复编号经核对可以拿原回执，推荐失效后不能以旧来源新建申请。找人只能查积压及来信、见面资格，不能查渠道、二维码或申请正文。
- 入口读取通知清单、摘要和单条目标前向联系方式进程复核。以收件人、活动、编号、版本为准，每批至多 500 条。延迟投递由联系方式进程向活动组核对到期项并回交结果。没有权限时不显示正文或重定向目标。

## 一次报名怎么走

直接报名仍走 `POST /api/invites/:code/join`。带邀请码注册时，[入口接续报名](../../packages/server/src/registration-invite.ts)，从账号服务的注册回执取本人编号和邀请码。注册与报名分别提交，报名失败时账号仍保留。下表以普通新报名为例。

| 环节 | 合并前 | 合并后 |
| --- | --- | --- |
| 识别人和活动 | 入口和报名进程验身份，向活动登记申请 | 入口保留原地址，报名模块验证身份并定位活动 |
| 确认主办方 | 占用申请期间向账号核对 | 事务前向账号进程核对创建者状态，锁定后复核创建者未变、活动未停止报名 |
| 当前规则 | 活动和名单分别占用，返回短期凭据 | 同一事务[先锁场次再锁活动行](../../services/event/src/service/access.ts)，重查邀请码、活动状态、原成员、入场方式、暂停和截止 |
| 最后一席 | 报名处检查容量，另通知名单和活动释放 | 报名模块在锁内按[已入场的参加者人数](../../services/signup/src/service/members.ts)核对名额，创建者和待审者不占座 |
| 答卷和资格 | 跨进程保留题版，通知结束时释放 | 名单模块在同一事务核验当前题版的必填答案，仅返回符合条件的编号 |
| 提交 | 分别结束临时登记 | 同一事务写入待审或已入场的成员记录及变更事件，失败一起回滚。通知随后按事件处理 |

旧的短期登记和两次收尾请求已移除。旧用户可能已经入场而名单归属未收到回执。迁移只给对应的未认领行保留旧申请人编号，不据此自动认领。该用户仍要重新验证，若已入场则只补归属，不能再次授予主办方已撤掉的职责。详见[活动迁移](../../services/event/migrations/0013_single_transaction.sql)与[名单迁移](../../services/roster/migrations/0008_single_transaction.sql)。

- [报名](../../services/signup/src/service/enrollment.ts)核对暂停、截止、容量和移出状态。仅限名单的活动不走普通加入。待审者只能看本人进度和允许公开的资料。拒绝后可以重新申请，移出后须由管理者放回。从审批改为直接加入时，[按申请顺序放行](../../services/signup/src/service/pending.ts)仍符合条件的人，满员即停，缺必答项的人保留原申请。
- [报名题](../../services/roster/src/forms)在手机整屏逐步填写，主要操作留在底部。用“保存并退出”存草稿，最终提交按题版保存。本人核对后才能使用名单预填。旧题默认只给主办方。另设联系方式题必须写清用途，是否给出由本人选。复用接口只给本人本场或上一场有效答卷里明确映射的身份和技能。报名答卷与画像草稿分别保存。管理者只能看本场已交答卷。[资格核对](../../services/signup/src/service/registration.ts)只传编号，不传答案。缺必填项时先补答，核验服务不可用时稍后重试。同一事务内按当前题版确认。
- [名单](../../services/roster/src/service)分为只填资料和直通。只填资料不会授予职责或自动入场。直通可越过普通报名的暂停、截止和容量限制，仍检查必答题、移出和活动结束。只填学号时可以多人分别申请同一行，主办方核对本人回执后选定申请，先提交的人不能占住这一行。

### 活动里谁能做什么

[角色规则](../../packages/policy/src/index.ts)区分创建者、管理和现场权限。身份按场次和当次入场核对，离场或移出后再回来，原职责和比赛任命不会自动恢复。

| 身份 | 可以做的事和边界 |
| --- | --- |
| 创建者 | 正式发布、复制、结束、删除活动、任免管理员。不能退出自己创建的活动 |
| 管理员 | 协助改场、管理板块、审批、看名单、导出、设置其他职责和助手开关，不能任免或移出管理员 |
| 工作人员 | 按现场权限补签和确认任务。单凭这项职责不能看报名答卷和导出名单 |
| 成员、嘉宾、评委 | 按板块规则参与活动。嘉宾没有额外管理权。只有被指定到某场比赛的评委可在评分窗口内打分，不能给自己打分 |

## 主办方怎样安排活动

**活动步骤**的默认安排来自六份[起始配置](../../packages/schema/extensions)。不设时间的活动[从一个现场步骤开始](../../services/event/src/defaults.ts)。管理者可在 [`/api/events/:id/phases`](../../services/event/src/phases/routes.ts) 读取和保存 1 到 12 个步骤，增加、删除、改名或排序。定时步骤[不能重叠](../../packages/schema/src/schedule-issue.ts)，也能用 `POST /api/events/:id/phases/switch` 手动推进。旧档案缺少 `phase_source` 时保留原安排，先向管理者提供[升级预览](../../services/event/src/phases/read.ts)，确认后才写入新版。保存要[核对版本](../../services/event/src/phases/manage.ts)。修改会影响当前步骤时，系统显示受影响人数并请管理者确认。删除当前步骤前须先切到别处。

**板块和小组件**各自在[板块目录](../../services/activity/src/modules)里用一份 `block.json` 说明规则。日程、签到、组队、项目看板、比赛、打卡、抽奖与破冰、反馈、广场、相册共用[同一种格式](../../packages/schema/src/extensions.ts)。[作品](../../services/activity/src/modules/board/index.ts)可按个人提交，也可关联队伍。[比赛](../../services/activity/src/modules/contest/entrants.ts)可以从本场成员、手填名单、队伍或作品取参赛者。单独开比赛无需先开组队和作品。

**图文、问卷、投票和接龙**共用[通用板块的读写流程](../../services/activity/src/records)，创建后须另行开放。[外部窗口](../../services/activity/src/external/access.ts)还要核对平台允许的版本、主办方本场授权、板块编号和本人当次入场。[只写授权](../../services/activity/src/external/read.ts)不回传保存的字段值。关闭或撤回授权后，旧页面不能继续使用原权限。

**后台即时更新**依赖事件转发。后台任务开启 `EVENT_RELAY_ENABLED=1`、活动进程开启 `EVENT_CONSUMERS_ENABLED=1` 后，[活动进程](../../services/event/src/compose/consumers.ts)从 Redis Streams 读取变化。每个可见的主办方后台页面通过 [`GET /api/events/:id/updates`](../../services/event/src/updates/stream.ts) 建立一条服务器推送连接（SSE）。每批发送前重新核对账号和管理权限。[消息](../../services/event/src/updates/feed.ts)只报三类变化，分别是活动、报名与成员职责、现场板块。板块变化另带编号，不传成员资料和表单值。页面按权限重读内容。断线时[每 5 秒补读](../../packages/features/event/src/manage/updates.ts)，重连后再读最新状态。页面隐藏时停订，重新可见时恢复。

## 进场后会发生什么

- **活动主页**由[入口](../../apps/api/src/home/sources.ts)先查本人已入场和活动已发布，再取板块进度、通知和未结束活动的助手状态。画像或找人任一入口开启时才读画像状态，活动未结束且当前步骤的主按钮指向收件箱时才查待处理的联系申请。返回前重查本次入场、职责、当前步骤、入口设置和结束状态。入场身份或职责变化时停止交付。步骤或设置有变时重读一次，仍有变化就提示刷新。
- **主页入口**按板块说明和开放状态[拼装](../../apps/api/src/home/slots.ts)，优先采用主办方排好的顺序。同类可以放多份，按实例编号区分，同名时加序号。旧场未配置入口时保留原有占位。尚未开放的入口可提示开放时间，不能提前操作。[当前步骤](../../apps/api/src/home/guidance.ts)决定行动建议，不授予额外权限。[破冰](../../packages/features/event/src/icebreaker/index.tsx)由两人当面轮流回答，不保存答案。
- **本场画像与找人**可分别关闭。[关闭本场画像](../../services/profile/test/entry-access.test.ts)后，旧入口和访谈不能再用，个人主页的发布状态不变，已有发布版且符合条件的人仍可找人。[关闭找人](../../services/match/test/entry-access.test.ts)后，发现、星球、队伍找人和旧对话里的找人工具都不可用，已开放的普通活动问答仍可使用。
- **团队与项目海报**按[当次入场](../../services/activity/src/team/credits.ts)分别确认署名，团队作品另核对[本次入队身份](../../services/activity/src/modules/board/authorship.ts)。本人同意才显示姓名和已确认的分工，其他成员只计人数。含联系方式的昵称不印。[预览](../../packages/features/activities/src/poster/read.ts)和[下载](../../packages/web-kit/src/poster/poster-dialog.tsx)都会重读，内容或授权改变须重新生成。已经保存在设备上的图片无法收回。
- **画像与分享**沿用本人发布版，参加下一场活动不用重做。第一步可提交材料、填简短资料或跳过材料。[访谈](../../services/agent/src/interview-materials.ts)通过 `profile` 复核本人本轮选中的材料。照片须经过处理和审核，[发布前](../../services/profile/src/service/photo-approval.ts)重新核对本人、用途和当前引用。发布前可逐条核对不超过 20 字的经历短句。确认后只附在发布版本上，不改原文。每次发布单独选择是否公开，未勾选时不向场外开放。读者还受每条事实的受众和用途限制。[分享首个响应](../../apps/site/lib/profile-preview.ts)匿名读取公开版，生成名字、简介和预览图，缺头像时使用既有默认图。读不到公开版时只给通用预览。[导出](../../packages/features/profile/src/save-card.ts)保存前重读本人同一公开版本，排除本场需要。长图默认附上本人的分享用联系方式和主页二维码，两项可分别去掉。只有本人看过成品后才能保存或调起分享。二维码打开的是匿名版。同场、公开、预览和长图沿用原版说明书。阅读区宽度至少 600 像素时使用 868 宽的纸面，正文宽 820。小屏改用 456 宽的纸面，保留图文左右位置和浏览器双指缩放。下载取公开版，输出 1080 像素宽、随内容加长的 PNG。没有作品、经历或照片时不空出相应栏目。
- **活动助手和推荐**从活动主页进入 `/find`。本场开放问答和日程读取时，未发布画像也能问日程。发布后若找人和问答都开放，就能在同一段对话里问日程、找人、看图表。此前仅有问答权限的历史和可找人的会话使用不同编号，不混用权限。刷卡、对话和队伍入口核对本场资格与授权。候选人在场、已发布、同意被推荐并满足当前条件才可见。词没对上会影响顺序，不能把人提前删掉。`/discover` 刷卡不调模型，理由不超过 30 字。点云朵时才提问，普通问题以 80 字为限。进入星球可以继续提问，简卡外单列理由。点头像或卡片时先保留已有内容，核对通过才交付完整画像。失去资格时收回。
- **图表**由 `ui.show_skills` 选择个人、双方或全场。助手只接收和读者同范围且允许引用的内容与计数。按原话核对结论，数字不符时用程序核准的数量。恢复结论时根据当前读者、会话、活动和授权重查。个人和对照逐项按事实去重，实心代表做过，空心代表本人自述。全场另查名单权限，按不同成员计数，最多列 60 项。点开看来源，不打分。
- **星球名单**走 [GET /match/events/:eventId/planet](../../services/match/src/discovery/planet.ts)。普通参加者须有本场名单查看权，名单中还要逐个核对推荐资格。每批最多 24 位，只交付人名、允许的头像和必要编号。点开前用 `review` 复验本批编号，失败时收起相应资料，复验不新增曝光。名单关闭时显示匿名光点并说明原因。
- **本场需要**由本人按场次管理。论坛默认只用于推荐，其他模板默认本场成员可见。活动里的说明书只显示获准展示的需要。对方的需要仅用于推荐时，只说对方能提供的帮助。默认对话曝光每人每小时 3 次、每天 12 次，发现单独轮换。未处理申请总数达到 `MATCH_PENDING_LIMIT`（默认 20）时暂停新增人选展示。
- **加好友**时右滑或点“想认识”先开窗。[申请话题](../../services/match/src/discovery/application-topics.ts)从双方允许彼此看到和引用的内容中挑选。有对应经历的本场需要最多选两项，另留一个认识选项。只在本人填写且匹配时自动起草。选定编号和版本在起草前后复核。本人能手写，点击发送才送达。对方已申请时读原理由，消息或刷卡点一次同意就成为好友。同场还可从个人主页发起。底栏的“看联系方式”回到正文，任何一方都能解除。
- **联系栏**同时用于公开主页与活动里打开的完整画像。页面服务确认当前发布版及活动身份，[联系服务](../../services/contact/src/panel.ts)逐项筛选可见范围，再复核同一版本。本人专属项不对他人返回。锁定项只有种类。获准的图片也要凭短时凭据再次核验，禁止缓存。每个图片种类在 `contact.contact_qr_codes` 中独占一条记录。旧图原样迁移，首次设置前保留仅本人权限。图片与文字由同一份[种类说明](../../packages/schema/src/contact-methods.ts)驱动。推荐和模型读不到联系资料。长图保留公开主页码，不导出联系图片。
- [联系服务](../../services/contact/src/limits.ts)按上海自然日计算每日发送数。`CONTACT_DAILY_REQUEST_LIMIT` 默认每人每场 20 次。补句只可一次，撤回不返还当日额度。同场同向撤回后 `CONTACT_WITHDRAW_RESEND_LIMIT` 默认允许重发一次。关闭申请窗、幂等重试、自动清理不算主动撤回。旧记录里没有决定时间的不追溯。
- **结束和回顾**按活动实际结束时间判断。停止新增报名和本场新介绍，普通签到、打卡和开奖关闭。授权补录、日程收藏和仍在窗口内的评分另行判断。撤下队伍的原队员仍可自行退出。公布前按有效成员核算项目、选票和评分，公布后保留当时名次。活动评价归 `activity`，见面反馈和分享意愿归 `match`。管理者可在[报表](../../apps/api/src/reports)查看汇总，导出获准的对账列。

## 助手能读什么

- 连续对话和自主调用工具都由 LibreChat 运行。服务不可用时提示 AI 暂时无法使用，不会自动改走直连模型。板块在 `ai` 里声明读取范围、适用身份和工具。[生成脚本](../../scripts/extensions/generate.mjs)产生工具清单，[初始化](../../infra/librechat/assistant-tools.mjs)为共用助手配置基础工具和默认开放的成员能力。[对话进程](../../services/agent/src/librechat-agents.ts)按场次和用途同步定制清单，核对 LibreChat 回执。
- [助手配置](../../services/assistant/src/settings.ts)受主办方开关、板块是否开启和工具是否可用约束。[调用前后](../../services/assistant/src/service.ts)都重新核对入场、用途和授权版本。关闭一项后，旧对话也不能继续读取。多个板块共用一个工具时，[只读仍获准的来源](../../services/activity/src/assistant-data.ts)。[说明检查](../../scripts/extensions/catalog.test.mjs)会拦下声明读取联系方式的板块。
- 活动、团队和项目的单次文案建议共用[起草流程](../../packages/server/src/creation-draft/index.ts)。[通用入口](../../services/agent/src/creation-draft/index.ts)在请求前后复核本人和资料，原有[建场入口](../../services/event/src/draft.ts)也沿用同一流程。本人核对后才采用。后台的[活动总结](../../services/activity/src/modules/field_notes/block.json)只用主办方填写的笔记。实测用的模型、替代数据和未经过 LibreChat 的部分见 [AI 核对记录](../phase-3b/ai.md)。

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
| PostgreSQL | [迁移顺序](../../packages/db/src/migrations.ts)为冻结的 `packages/db/migrations`、公共变更 `packages/db/changes`、14 个有表模块各自的 `migrations`。按各模块最新迁移快照共 68 张业务表，另有 `shared.outbox` 和 `shared.processed_events`。同一进程的模块使用同一数据库，保留各自的表分区 |
| 数据库角色 | [角色配置](../../packages/db/src/roles.ts)保留 14 个模块角色。组合进程另有组角色，继承组内角色。单模块进程只用原角色。入口没有数据库连接。后台任务沿用后台数据库连接，不继承七个进程的口令 |
| Redis | 限流、对话消息流、推荐曝光与轮换、刷新队列、材料任务、服务间事件。推荐记录和反馈仍由 `match` 写入自己的数据库 |
| [worker](../../apps/worker/src) | 设置 `EVENT_RELAY_ENABLED=1` 后，从[各库发件箱](../../apps/worker/src/outbox-sources.ts)向 Redis Streams 转发事件，也把到期的推荐刷新任务交给 `match`。接收方须设置 `EVENT_CONSUMERS_ENABLED=1`。`notify` 在自己库里去重和补发 |
| 上传与解析 | `event`、`share`、`material`、`file` 使用兼容 S3 的对象存储，本机用 SeaweedFS。项目附件要经过扫描。本机 `files` 可启用 ClamAV，`parser` 可启用 [Python 解析器](../../apps/parser)和 ClamAV |
| [材料任务](../../apps/worker/src/materials/index.ts) | 设置 `MATERIAL_WORKER_ENABLED=1` 才处理材料队列。该进程沿用同一个数据库连接读取材料和身份信息。材料解析在分库条件下仍待验证 |
| 登录和 AI | `identity` 对接 Logto。`agent` 接 LibreChat，后者使用 MongoDB。单次文案起草、找人内部评估、申请理由和经历短句按配置直接调用模型。照片说明按配置使用视觉服务、DeepSeek 或占位说明 |

[合并时的逐表核对](../phase-3b/upgrade.md)记录的是移除三张临时表后的数据。后续[活动类型约束](../../services/event/migrations/0014_activity_kind_format.sql)改为检查标识格式。[广场帖子、图片及举报](../../services/event/migrations/0015_widget_instances.sql)与[评价和汇总](../../services/activity/migrations/0003_feedback_instances.sql)各自补上原入口的实例编号，原匿名票数保留。[删除入口](../../services/event/src/service/widget-instances.ts)后旧编号不可复用，关闭、改名和移动都保留内容。为活动总结等板块新增的 [`activity.draft_budgets`](../../services/activity/migrations/0004_draft_budgets.sql)按活动和板块种类[预留起草额度](../../services/activity/src/automation/access.ts)，同场同类的多份板块共用额度。

[活动服务](../../services/event/src/compose/consumers.ts)还负责定时切换步骤、登记导出提醒和清理过期评价。活动结束满 30 天时，[推荐服务](../../services/match/src/retention/due.ts)复核结束时间、保存匿名汇总、清理本场需要和推荐明细，再请名单服务保留匿名人数、清理名单和答卷。[对话服务](../../services/agent/src/retention/index.ts)向活动服务复核结束时间，按场清理到期的找人记录。[联系服务](../../services/contact/src/retention.ts)汇总介绍次数，保留已同意且未撤回的独立联系方式授权，解除其与该场活动的关联。三处任务各自重试，不能假定同一刻全部完成。本人注销另行处理。

## 怎样核对

- 前端分站与预览可查[正式构建检查](../../apps/app/test/pages/production.mjs)和[浏览器测试说明](../../apps/app/test/pages/README.md)。页面基线使用虚构数据和模拟请求。
- [测试专用的本地装配](../../apps/api/test/support/local)允许多个模块在同一进程配合，正式环境按七组分别启动。进程和路由可查[服务装配](../../apps/api/test/service-wiring.test.ts)、[模块边界](../../apps/api/test/architecture.test.ts)、[网关分发](../../apps/gateway/test/gateway.test.ts)和[迁移测试](../../apps/api/test/migrations.test.ts)。新增服务按[扩展指南](15-extending.md)办理。
- 业务边界可查[报名与放回](../../apps/api/test/signup-admission.test.ts)、[学号核验](../../services/roster/test/student-applications.test.ts)、[角色](../../apps/api/test/role-boundaries.test.ts)、[主页](../../apps/api/test/member-home-access.test.ts)、[分享](../../apps/site/test/share.test.ts)、[发现](../../services/match/test/discovery.test.ts)、[旧对话](../../services/agent/test/access.test.ts)、[联系](../../services/contact/test/exchange.test.ts)、[通知重投](../../services/notify/test/redis.test.ts)和[导出](../../apps/api/test/reports-reconciliation.test.ts)。更多例子见[能力对照](../phase-2/capabilities.md)。
- 阶段 3B 可查[报名并发和失败回滚](../../scripts/e2e/merge/registration.mjs)、[手动步骤](../../services/event/test/manual-phases.test.ts)、[主页扩展](../../apps/api/test/member-home-extensions.test.ts)、[即时更新](../../services/event/test/updates.test.ts)、[助手开关](../../services/assistant/test/controls.test.ts)、[工具清单与开关](../../services/agent/test/assistant-tools.test.ts)和[五场虚构活动](../../scripts/e2e/extensions/five-events.mjs)。
- [本机联调](../../scripts/e2e/services.mjs)启动一个入口、七个业务进程和后台任务，接专用 PostgreSQL 与 Redis。登录使用[模拟身份服务](../../scripts/e2e/mock-oidc.mjs)。[流程脚本](../../scripts/e2e/scenario.mjs)核对接口行为，未接真实对象存储、解析器、LibreChat 或 DeepSeek。不能用这组结果认定真实登录、文件上传解析、模型效果、现场并发容量或线上部署已验收。
