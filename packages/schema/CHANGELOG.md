# @jiaoji/schema 变更记录

改契约的提交必须同时更新本文件，并在受影响任务的 STATUS.md 中留言。日期用绝对日期。

## 2026-12-12 · 任务 30 / 32 · 广场图片上对象存储、帖子编辑与公告、板块设置（D51）

- 新增 `PostKind`（`post` | `announcement`）、`UpdatePost`、`PostFilter`；`CreatePost` 增加 `kind`（默认 `post`）；`EventPost` 增加 `kind`、`edited_at`、`can_edit`。
- 新增 `EventSettings`、`EventSettingsEdit`、`PostingRule`、`DEFAULT_EVENT_SETTINGS`、`resolveEventSettings`；`EventEdit` 增加 `settings`（只传要改的项）；`OwnedEvent` 和 `PublicEvent` 增加 `settings`（完整）。
- PostgreSQL 增量迁移 `0006_event_plaza_objects`：`event_post_images.bytes` 换成 `storage_key`（旧的本地阶段图片清空）；`event_posts` 增加 `kind`、`edited_at`；`events` 增加 `settings`（jsonb，默认 `{}`）。
- 新接口：`GET|PATCH /events/{id}/posts/{postId}`；`GET /events/{id}/posts` 增加 `kind`、`mine` 查询参数。
- 受影响：任务 32（页面）；部署需要配置 `S3_*`（和材料模块共用）才有图片功能。

## 2026-12-12 · 任务 30 / 32 · 活动广场（D50）

- 新增 `event-plaza.ts`：`CreatePost`、`EventPost`、`PostPage`、`CreateComment`、`PostComment(s)`、`PostLike`、`PostPin`、`UploadedImage`、`PostImage`、`EventPhotos`、`PlazaAuthor`，以及常量 `POST_BODY_MAX`、`COMMENT_BODY_MAX`、`POST_IMAGES_MAX`、`POST_IMAGE_BYTES`。
- `PublicEvent.viewer.event_id`：入场成员也能拿到（原来只有主办方）。
- PostgreSQL 增量迁移 `0005_event_plaza`：新增 `event_posts`、`event_post_images`（图片字节存库）、`event_post_comments`、`event_post_likes`。
- 新接口（都在 `/events/{id}/` 下，只有本场成员和主办方）：`GET|POST posts`、`DELETE posts/{postId}`、`PUT posts/{postId}/pin`、`POST posts/{postId}/like`、`GET|POST posts/{postId}/comments`、`DELETE posts/{postId}/comments/{commentId}`、`POST images`、`GET images/{imageId}`、`GET photos`。
- 受影响：任务 32（页面）。广场内容不进模型、不进推荐。

## 2026-12-12 · 任务 41 · 找人接入主链路（D49）

- **`match.*` 占位改为稳定契约**（`src/mcp/match.ts`）：`match.find`（服务端跑流水线并直接推简卡）、`match.browse`、`match.get_person`、`match.ask_about`、`match.compare`、`match.feedback`、`match.introduce`（只生成草稿）。新增 `PersonBrief`、`PersonDetail`、`PersonFact`、`PersonCoverage`、`MatchFit`。
- **删除占位**：`match.my_edges`、`match.search`、`match.who_offers`、`match.who_seeks`、`match.set_intent`（意图理解在 `match.find` 内部完成；双盲和“谁在找我”移到后续阶段）。`match.get_person` 和 `match.compare`、`match.introduce` 的参数与输出已重写。
- **`ui.*` 新增五个推荐侧的工具**：`ui.show_people`（模型只传 id，卡片由服务端按权限生成）、`ui.open_person`（在对话中间打开详情）、`ui.compare_people`（对比表）、`ui.show_need`（我理解的需求）、`ui.show_shortlist`（候选夹）。`UiDirective` 联合增加这五个分支（`ui.open_person` 可带 `intro_draft`），新增 `CompareTable`、`NeedView`、`ShortlistView`；SSE 的 `ui.directive` 事件随之变化。
- 受影响：任务 10（网关 `AgentTool.run` 增加第三个参数 `ToolContext.emitUi`）、14（渲染 `ui.show_people`、`ui.open_person`）、42、43、24（发送介绍请求）。
## 2026-12-12 · 集成分支 · 个人主页与活动管理选项

- 新增 `me.ts`：`MyHome`（账号信息）、`ContactInput`/`ContactChannel`（微信号、手机号、邮箱，受众 `public | event | connected | owner`，最多 6 条）、`PublicProfile`（`/p/{handle}` 的内容）、`DisplayNameInput`、`checkContactValue`。联系方式不进模型（D23），没有对应的 AI 工具。
- `event.ts`：`EventEdit`、`OwnedEvent` 增加 `registration_paused`、`join_deadline`、`announcement`；`PublicEvent` 增加 `announcement`、`registration`（`open | paused | closed`）、`join_deadline`。这三项不在 `EventDraftField` 里，AI 不能改。
- PostgreSQL 增量迁移 `0004_home_and_event_options`：`events` 增加三列；新增 `user_avatars`（头像，本地存字节）、`profile_snapshots`（本人点“发布”时存下的画像快照，画像服务任务 21 接入前的过渡，之后删除）。

## 2026-12-12 · 集成分支 · 活动参加者名单

- `event.ts` 新增 `PeopleVisibility`（`organizer | members | public`，默认 `members`）、`EventPerson`、`EventPeople`。`EventEdit`、`OwnedEvent`、`PublicEvent` 增加 `people_visibility`。
- 新接口 `GET /invites/{code}/people`：按可见范围返回已入场成员的昵称、handle 和身份；14–17 周岁的成员只对本场成员显示（D5）；不含联系方式和年龄段。可见范围只能由主办方在管理页改，不在 `EventDraftField` 里，AI 工具改不了。
- PostgreSQL 增量迁移给 `events` 增加 `people_visibility` 列。

## 2026-12-11 · 任务 30/31 · event.get_draft 与 event.propose 定稿（决定 D31）

- 新增 `mcp/event.ts`：`event.get_draft`、`event.propose` 由占位转为 stable。`event.propose` 一次最多 20 条 `{field, value, origin, quote?}`；时间、地点、名额、费用、亮点、安排、须知、报名方式和主办方名称是事实字段，写入必须 `origin: said` 并带原话，由服务端核对。导出 `EVENT_COPY_FIELDS`、`EVENT_FACT_FIELDS`、`EventDraftOp`、`EventDraftView`。
- `placeholders.ts` 里的 `EVENT_TOOLS` 改名 `EVENT_PLACEHOLDER_TOOLS`，只剩 `event.apply_template`、`event.generate_cover`、`event.propose_page`；`EVENT_TOOLS` 现在从 `mcp/event.ts` 导出，含五个工具。
- 对话行 `conversations.event_id` 沿用原列，不改表。
- `EventDraftView` 增加 `today`（北京时间的日期和星期），让 AI 换算“下周六”这类说法。

## 2026-12-11 · 任务 30 · 活动信息与活动接口

- 新增 `event.ts`：`EventInfo`（含地点、副标题、关键词、主办方名称、名额、费用、亮点、活动安排、参与须知）、`EventEdit`、`OwnedEvent`、`PublicEvent`、`EventSummary`、`MyEvents`、`EventMember`、`MemberAction`、`EventSuggestion`（AI 起草结果）、邀请码规则和 `missingForPublish`。
- `PublicEvent` 不含面向人群。`EventContext`、`EventProfile`、`EventRead` 保持原样。
- PostgreSQL 增量迁移增加 `events`、`event_profiles`、`event_members`。

## 2026-12-11 · 任务 11 身份数据迁移

- PostgreSQL 增量迁移为身份域增加服务器端会话、短时登录流程、登录计数和历史 handle，并增加 `users.handle_changed_at` 与微信 unionid 查询索引。现有共享 Zod 结构和领域事件契约保持原样。

## 2026-12-11 · 任务 22 · 内置镜头

- 更新职业、黑客松和休闲镜头的提示与栏目文案。休闲镜头生活照可跳过。
- 学术镜头的覆盖项改用 P1 已注册的 `projects>=1`，暂以「论文与研究项目」呈现已确认的论文和项目。正式论文积木注册后可继续按 `publications` 展示。

## 0.1.0 · 2026-12-10 · 任务 00 建立基线

- 基础枚举：`Audience`、`AiUse`、`ViewerKind`、`AgeBand`、`EventKind`、`LensKind`、`TemplateId`、`ImageRef`。
- 短 ID：事实 `f_` + 8 位、积木 `b_` + 6 位（56 字符字母表，去掉 0 O o 1 I l）；handle 规则与保留词表。
- 事实 `Fact`、语义角色 `FactRole`、来源 `SourceRef`、默认受众 `FACT_DEFAULTS`。
- 积木注册表 `defineBlock` / `registerBlock` / `blockFieldRoles`，`role()` 标注 `x-role`；P1 积木：cover、about、experience、projects、featured、offers、seeking、collaboration、interests、gallery、links、contact、text。
- profileData v2（`ProfileData`）：版式 + 事实 + 主人信息，带引用完整性校验。
- 镜头 `LensConfig`、活动档案 `EventProfile`、`EventContext`；内置镜头 pro / hackathon / academic / casual（起始版本，由 22 打磨）。
- 流程状态 `BuilderPhase`、`ChecklistState`。
- MCP 工具：`profile.*`（get_context、get_draft、propose、polish 已定；set_strengths、request_review 占位）、`material.*`、`ui.*`；`event.*`、`match.*` 占位。
- 画布操作 `CanvasOp`、`applyCanvasOps`、`DraftPatchRequest`。
- SSE 事件：message.started/delta/done、tool.started/finished、canvas.patch、ui.directive、checklist、material.updated、run.error。
- API 前缀与错误格式；领域事件；`Viewer`、`ProfileRead`、`EventRead`。
- JSON Schema 导出（`generated/`）。
