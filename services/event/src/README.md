# 活动模块（任务 30）

数据结构见 `packages/schema/src/event.ts`，设计见 [11](../../../docs/design/11-event-creation.md)。

## 接口

写接口要求登录，且 `Origin` 等于 `AUTH_PUBLIC_ORIGIN`。下表的“主办方”包括创建者和管理员。管理员可以改草稿，代替创建者发布会返回 403。其他已登录用户访问管理接口返回 404。

| 方法与路由 | 谁能用 | 作用 |
| --- | --- | --- |
| `GET /api/events` | 登录用户 | 我主办的、我参加的 |
| `POST /api/events` | 登录用户 | 建草稿，内容可以只填一部分 |
| `POST /api/events/ai-draft` | 登录用户 | `{ idea }`，返回起草建议和基于原话的填表字段，不保存活动 |
| `POST /api/events/:id/recap` | 主办方 | 结束后按日程、到场人数与公开作品生成回顾草稿，返回来源，不自动发送 |
| `GET /api/events/by-conversation/:conversationId` | 对话主人 | 对话里正在起草的活动，给右栏预览读 |
| `GET /api/events/:id` | 主办方 | 读活动（含面向人群） |
| `PATCH /api/events/:id` | 主办方 | 改活动，只传要改的字段 |
| `POST /api/events/:id/publish` | 创建者本人 | 发布，生成邀请码和活动档案。带预览时在同一场锁内复核，重试也要核对原稿和报名资料。旧版空请求仍可使用 |
| `POST /api/events/:id/cancel` | 创建者本人 | 传 `confirm: true`，可附 `reason`。已发布的活动只能取消一次，重试返回原结果 |
| `POST /api/events/:id/code` | 主办方 | 换邀请码，旧码立即失效 |
| `GET /api/events/:id/members` | 主办方 | 成员列表 |
| `PATCH /api/events/:id/members/:userId` | 主办方 | 通过、拒绝、移出、允许重新申请、手动递补或撤销，见[报名服务](../../signup/src/index.ts) |
| `PATCH /api/events/:id/members/batch` | 主办方 | 批量审核、移出或递补，可按操作号撤销尚未生效的决定 |
| `GET /api/events/:id/context` | 主办方 | AI 读到的活动上下文 |
| `POST /api/events/:id/leave` | 成员 | 退出 |
| `GET /api/invites/:code` | 任何人 | 公开的活动信息，**不含面向人群** |
| `POST /api/invites/:code/join` | 登录用户 | 报名，返回 `active`、`pending` 或 `waitlisted` |

## 功能模块（决定 D60，[16](../../../docs/design/16-activity-plan.md)）

日程、签到、组队、项目看板、比赛、打卡任务、抽奖等按场开启。各板块的代码和说明见[活动板块](../../activity/src/modules)。新增板块遵循[扩展手册](../../../docs/extending/README.md)。主办方可在“现场”逐项配置和开关。

| 方法与路由 | 谁能用 | 作用 |
| --- | --- | --- |
| `GET /api/events/:id/activities` | 本场成员、主办方 | 模块列表，按访问者裁剪 |
| `POST /api/events/:id/activities` | 主办方 | 开一个模块 |
| `PATCH /api/events/:id/activities/:activityId` | 主办方 | 改标题、配置、接线、开关；要带读到的 `version` |
| `DELETE /api/events/:id/activities/:activityId` | 主办方 | 删除；有别的模块接着时拒绝 |
| `POST /api/events/:id/activities/:activityId/actions` | 按动作 | 收藏、扫码签到、补签等；`request_id` 保证重发不重复执行 |
| `GET /api/events/:id/activities/:activityId/code` | 主办方 | 当前签到码 |

## 发布与邀请

- 新建填写名称、时间和地点。可选时间或地点还没定，介绍选填。三屏提交的 [PublishPreview](index.ts) 包含本次预览。核对不一致时返回冲突，前端提示打开原活动或查看我的活动，另办须本人确认。
- 选 `time_pending` 后仍在报名，不能同时选手动推进或填起止时间。活动改期或改地点后，已报名的人收到一条站内通知。取消活动还会通知待审核和候补的人，邀请页与活动主页保留取消原因。取消后可导出原记录。
- 只限名单的场次要先备好入场名单。空日程、未设奖品等不会挡住发布，配置齐全后参加者和助手才看得到。
- 表单可以独立建场。起草服务不可用时仍能手动编辑并保存，草稿没有公开链接。创建者确认发布后，`/e/<邀请码>` 和海报背景都按同一个码读取，换码会同时停用旧邀请与旧图片地址。
- 迁移 `0006` 把已有活动的当前码记入 `event.issued_invite_codes`。新码和活动在同一事务写入，换码保留原码，碰到已用码自动重抽。这张表只有码，不关联个人或活动。升级前已被替换的码没有历史记录，无法补录。
- 虚构样例见[创建者与管理员](../test/publish.test.ts)及[河岸纸桥夜和原型黑客松](../../../apps/api/test/publish-invite.test.ts)。

## 发布后对话与海报背景

- POST /api/events/:id/conversation 由主办方新建活动关联对话。
- POST /api/events/:id/conversation/:conversationId/review 接收 { id, apply }，确认或放弃待确认修改。
- POST /api/events/:id/poster 上传或替换背景图，DELETE 移除。请求体为图片字节，最大 1.5 MB，支持 JPEG、PNG、WebP。
- GET /api/events/:id/poster/:posterId 允许已入场成员查看已发布活动的当前海报。草稿和更换海报只限创建者或管理员。GET /api/invites/:code/poster/:posterId 凭有效邀请码读取这场活动的当前海报。两种入口在读取图片后都重新核对权限与海报编号。
- 背景 ID 只由主办方上传接口写入 events.settings，图片本体保存在 ObjectStore。发布活动的 AI 修改保留原邀请码、报名和成员关系，必须由主办方通过 review 接口确认。

## 广场（决定 D50）

只有本场已入场的成员和主办方能读写，其余返回 403（没登录 401，活动没发布 404）。逻辑在 [plaza](plaza/)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/events/{id}/posts?cursor=&kind=&mine=1` | 帖子列表：置顶在前，其余按时间倒序，每页 20 条，`next_cursor` 为空表示到底；`kind=announcement` 只看公告，`mine=1` 只看我发的 |
| GET | `/events/{id}/posts/{postId}` | 单条帖子 |
| POST | `/events/{id}/posts` | 发帖 `{ kind?, body, image_ids }`，正文和图片至少一样；`kind: "announcement"` 只有主办方能发 |
| PATCH | `/events/{id}/posts/{postId}` | 作者改自己的帖子 `{ body, image_ids }`（image_ids 是改完后的完整列表，去掉的图连对象一起删），记 `edited_at` |
| DELETE | `/events/{id}/posts/{postId}` | 作者或主办方删，图片和评论一起删 |
| PUT | `/events/{id}/posts/{postId}/pin` | 主办方置顶 `{ pinned }` |
| POST | `/events/{id}/posts/{postId}/like` | 点赞开关 |
| GET / POST | `/events/{id}/posts/{postId}/comments` | 评论列表（时间正序）、发评论 |
| DELETE | `/events/{id}/posts/{postId}/comments/{commentId}` | 作者或主办方删 |
| POST | `/events/{id}/images?w=&h=` | 上传一张图（请求体是图片字节，≤1.5 MB，JPG/PNG/WebP），返回 `{ id, width, height }`，发帖时带上 id |
| GET | `/events/{id}/images/{imageId}` | 读图（私有缓存，`nosniff`）；没发出去的图只有上传的人看得到 |
| GET | `/events/{id}/photos` | 相册：已发出去的图片，新的在前 |

- 帖子和评论里的手机号、邮箱、微信号会被拒绝（422）；每人每小时最多 20 条帖子、60 条评论（429）。
- 内容不给模型读、不进推荐、不发领域事件。
- **图片在对象存储里**（决定 D51）：`src/storage` 的 `ObjectStore`，环境里配了 `S3_ENDPOINT / S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY`（可选 `S3_REGION`）就用 S3，否则没有图片功能（上传 503）。读图仍经过 API 判权限。没发出去的图一小时后在下次上传时清掉。
- **板块设置**：`events.settings`（`PATCH /events/{id}` 的 `settings`，只传要改的项）：`plaza.enabled`、`plaza.posting`（`members` | `organizer`）、`album.enabled`。广场关了，帖子和相册接口都返回 404；只有主办方能发帖时，成员发帖和传图返回 403，评论和点赞照常。

## 时段

- `GET /api/events/:id/phases` 返回本场已存的时段、当前编号、版本、下次刷新时间和是否处于空档。主办方可读草稿预览，其他人须已入场。没有面向人群、名单和联系方式。
- `PUT /api/events/:id/phases` 接受 `revision`、`time_zone`、`template_id`、`phases`，仅管理者可改。旧活动保留原值，管理者另见升级预览。选用预览时须带 `confirm_upgrade: true`。从旧学术会议升级时，晚宴归入交流，旧编号和记录仍保存在原版本。日程和地点不随时段改写。
- `POST /api/events/:id/phases/switch` 仅管理者可用。传 `revision` 和 `phase_id`，手动保持到恢复自动或活动结束。传 `phase_id: null` 恢复自动。版本过期返回 409，刷新后按新安排决定。活动结束后始终为回顾。
- 时间带时区偏移，以时间点比较，`time_zone` 供显示。报名到开场，现场三段默认均分，回顾从结束开始。开始时刻计入新段，间隙维持上一段，环节提示自由交流。自定义安排与新活动时间冲突时整次修改回滚，需先调整时段。切段不授予投票、签到等权限。
- 自动推进默认每 5 秒查一次到期项，读取遇到边界也会推进。活动行、下一次刷新时间与 `event.phase.changed` 在同一事务更新，实际时段编号改变才发消息。版本指本场时段修订号，配置、模式和空档变化也会刷新，不能用通知数推算。
- 虚构样例见 [五段时间](../test/fixtures/phase-samples.ts)与[六套入口](../test/guides-examples.ts)。在 [phases](phases/) 查看读写、时钟和定时检查。

## AI 起草

设置了 `DEEPSEEK_API_KEY`（或 `EVENT_DRAFT_API_KEY`）才开通。`EVENT_DRAFT_BASE_URL`、`EVENT_DRAFT_MODEL` 可以换成别的兼容 OpenAI 聊天接口的服务。发给模型之前会遮掉联系方式。

## 给其他模块

跨进程经 `EVENT_INTERNAL.context` 取已发布活动的类型、主题、目标、时段和版本。本地装配用同一语义的 `EventRead`。服务不直接读其他服务的表。

## 还没做

邀请码的有效期和次数上限、主办方转交、微信群码、邀请码查询的限流。

## 对话里起草（决定 D31）

`tools.ts` 实现 `event.get_draft`、`event.propose`，经 MCP 网关的 `event` 命名空间交给 Agent。

- 草稿跟着对话：`conversations.event_id` 指向它，第一次读取时自动新建。只有 `module = "event"` 的对话能用。
- 文案字段（名称、副标题、关键词、简介、面向人群、类型）AI 可直接写；事实字段必须 `origin: "said"` 并带 `quote`，要在这场对话里**用户自己**的消息中找到（忽略空白和标点），否则拒绝并说明原因。
- 含手机号、邮箱或占位符的内容拒绝写入。清空选填项可以，清空类型不行。
- 没有发布、邀请码、成员相关的工具。

## 谁能来

- “谁都能来”报名即入场，“我来审核”通过时确认名额，“只限名单”先核验。普通报名按人数上限判断。名单直通保留原规则。改为只限名单前先处理待审核和候补。草稿能先保存，发布时核对名单和核验方式。只填资料和只限名单互斥。
- 有人数上限时默认接收候补。开场前退出或增加名额会按排队顺序递补，开场后由主办方手动操作。见[候补](../../signup/src/service/queue.ts)和[修改活动](service/changes.ts)。
- 新页面为审核和移出保留 5 秒撤销期。收到 202 后将 `decision.id` 作为 `decision_id`，连同 `action: "undo"` 提交即可撤销。未执行的决定不通知。旧的即时单人接口保留。
