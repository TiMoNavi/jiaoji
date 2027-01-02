# @jiaoji/schema 变更记录

## 2027-01-02 只读场景与排期

- 保留数据库内的 `settings.artwork`，活动详情、主办方、公开邀请和活动列表在顶层 `artwork` 回传可选的场景与三色天空。参加者主页仍读 `poster.artwork`。原有 `settings` 只返回原来的项，不把海报样式当成开关，旧活动不增加值。

- 读取模板保留步骤的 `prop`。由模板提交整套排期时可带图标名，按同一格式校验，比较排期和保存时只使用活动字段。已保存的步骤不变。场景声明移入 `event-artwork.ts`，仍可按原方式导入 `EventArtwork`。

## 2027-01-01 活动场景

- 类型说明的 `creation.artwork` 可填场景与三色天空，步骤和板块的 `prop` 可填立体图标。未填时取默认场景和通用图标。
- 新场首次发布时由服务端保存 `settings.artwork`，旧场没有该字段，沿用原海报。参加者首页在 `poster`、本人活动列表在对应条目读取，邀请和主办方的读取位置见 2027-01-02 修订。列表也可返回已有的 `poster_id`，取图仍核对原权限。两项都不能通过编辑设置写入。

## 2027-01-01 AI 填表和回顾

- `EventAutofill` 新增可选的 `day` 和 `rough`。只说了哪天、没说几点时填 `day`，时刻由本人补。`rough` 标出按大概说法填的时间或人数，页面提醒可以改。旧客户端忽略这两项即可。
- `RecapFacts` 新增可选的 `session_titles`，只放已经办完的环节名称，最多 8 个，给主办方起草回顾用。

## 2026-12-30 活动目录与后台更新

- 已安装的板块、入口和起始配置由运行时清单严格核对。供外部阅读的 JSON 只给出可扩展代号的格式，MCP 仍拿到当前清单。时段保留旧字段，可给任意编号声明属性。
- LiveChange 限定为需要重读的范围，只有现场变化带板块编号。职责、活动设置和现场变更用各自的事件，消息不传操作内容。

## 2026-12-29 阶段 3B 共同约定

- `AGENT_INTERNAL` 只提供 `find` 给入口复核本人访谈。跨服务的消息读取、创建和解绑方法已移除。
- 名单按 `SIGNUP_DIRECTORY` 取本次候选，入口区分已发布与可在场外公开。人物卡按同次入场匹配发布编号。好友申请只由入口附上找人核对的依据，联系模块复查同次入场。通知的列表、摘要、打开与延迟投递使用经服务端确认的对象和版本。
- 办活动时，由对话进程核验会话、取回需要的本人原话，活动模块独立复核管理权和待确认操作。`ToolConversation` 只用于内部委派，`EVENT_CHAT_INTERNAL` 只允许对话进程调用。
- 报名改成组内同一次事务。移除活动、名单的三对临时占用与释放接口，浏览器入口不变。
- `HOST_TARGETS` 和 `TOOL_HOSTS` 限定开发及联调进程收到的目标地址，正式容器按同一份清单核对。
- 新增 `SERVICE_GROUPS` 及 `moduleHost`。按账号、文件、活动、联系方式、画像、找人、对话的顺序确定进程、端口和模块归属。浏览器地址、各模块公开接口和原有数据分区保留。

- 活动板块名称和顺序由各目录的 `block.json` 汇合。新增 `BlockDescription`、`PhasePeriod`、`PhaseLimits`、`ContestSource`、`ContestScoring`、`EventEntrances`、`LiveChange`。沿用服务分工、原版活动数据和身份权限界线。
- 活动服务的七种原生实现按目录装配。前端预留按目录索引的生成入口，合并服务后再接入。安装、测试、启动及打包前通过 `pnpm extensions:sync` 重建索引，索引不进入版本库。

## 2026-12-29 停点 3 第四轮修订

- `CONTACT_METHODS` 统一声明种类、显示名和文字或图片格式。二维码的种类、状态、可见设置和联系栏数量上限从它派生。联系服务迁移 0006 将每个旧图保留为独立条目，原图只对本人可见，主动修改前保留旧版提示。替代 2026-12-18 二维码只能由本人读取的限制。
- `ProfileContactSection` 仅交付允许展示的条目。未授权项只有种类，本人专属项对其他人省略。图片凭据短时有效，取图时按入口、发布版、身份和当前授权重验。联系方式接口是本人和个人主页专用接口，不向模型提供。内部 `confirmRead` 复核结果交付前的授权版本。
- `ApplicationSource` 区分活动推荐与直接从个人主页发起。申请先读取至多三个话题。每条 `ApplicationTopic` 有临时编号和双方依据，有需要时标注原话归属，同一人可以提出两条不同的需要。只允许自动选择已经匹配的本人需要。客户端选题时同时交编号、版本，不能替换服务端原话。

## 2026-12-28 停点 3 第三轮修订

- `match.introduce` 只接收目标并打开申请窗，不再转交对话生成的理由。旧 `intro_draft` 仅用来打开窗口。`member` 表示普通同场成员。
- 申请回执统一用 `ApplicationReceipt`。独立起草只能凭本场推荐号请求双方各自允许对方引用的原话，发送仍由本人决定。
- 本人可随当前版本一起交 `confirmed_summaries`，只在冻结后的 `ProfileFact.cardSummary` 中出现。旧画像没有短句也能打开。
- `ui.show_skills` 只选择个人、对照或全场及目标。对话存查询引用，原文和人数不在历史里。阅读时重新核对，数字按不同事实或不同人数计算。
- 新的 `applicationFacts`、`storySources` 和 `skillChart` 仅允许已识别的对话服务调用。

## 2026-12-28 停点 3 第一轮修订

- `DiscoveryQuery` 和 `TeamSearch` 增加可选的 `checked_in=1` 与 `unteamed=1`。同时启用取交集，返回中不包含名单或成员状态。
- 报名题可选 `target`，默认和旧问卷为 `organizer`。只有 `role` 和 `skills` 能带给本人核对，`contact` 只用注明收集用途的短文本。`RegistrationReusable` 只向本人返回可复用的本场、此前场次资料和本人编号。
- 待处理请求计数增加有留言和无留言两组。旧版仅返回总数时按原有留言规则处理。增加只给通知服务批量核对待处理申请的 `availableIntroductions`，以及为收件人核对本场申请人身份的 `incomingSource`。均不提供联系渠道或留言。
- 找人结果的 `DiscoveryPerson`、`PersonDetail` 增加可选 `card`。由 `matchPersonCard` 按同场权限生成，过滤社交账号和联系信息。送给对话工具的 `AgentDetail` 不带 `page` 和 `card`。
- `SaveProfileRegistration` 只接收本人编号、草稿版本和映射后的身份与技能。本人草稿提供 `owner_id` 和 `registration` 对照。`SaveProfileFirstStep`、`ProfileFirstStep` 新增可选 `made`、`part`，各 1–300 字，写入 `null` 可删除。证据可标记为报名资料。
- 注册请求可携 `draft_id` 与本次待注册信息核对。补存联系方式可用 `expected_user_id` 核对当前账号。联系申请支持空留言、补句、撤回和暂放。检查来件和发件状态的接口不返回联系方式。

## 2026-12-27 手填一句话介绍（U03）

- `SaveProfileFirstStep` 增加可选 `headline`（1–160 字）。没有封面时可手写一句话介绍，仍须本人核对后发布。省略时行为不变。已有介绍只在核对页修改。

## 2026-12-27 重报、签到、问答和会后入口（F·2、F·5、S·3、C·6、U11）

- `MemberAction` 增加 `allow_reapply`，只允许本场管理者把 `removed` 改成 `left`。不新增名额或恢复职责，本人仍需按当前规则重报。`approve` 沿用原入场检查。
- `RegistrationMine` 可返回 `correction_of`。未曾入场、已结束上一次申请且仍持有效邀请的本人补正当前答卷时，给 `RegistrationSubmitInput` 传原提交号和新的 `submission_id`。重试同号同答案幂等，旧版或过期提交不能覆盖新内容。
- `CheckinData` 增加可选 `session_label`、`checkin_ref`、`historical`、`present[].historical` 和 `present[].checkin_ref`。最后一项供管理者核对改期前的记录。`OnsitePeople.items[].checkin_ref` 仅用于签到名单，`mark` 可携同名字段防止误用旧名单。多会场增加汇总表，原明细文件名和列不变。
- `assistant.matchEnabled` 和 `MemberHome.assistants` 兼容增加 `people_enabled`。仅核实已入场且未发布时提示本场找人是否开放。`enabled` 与 `people` 仍用于判断能否新提问，发布后重新核对。
- 活动引导增加 `connections`，在收件箱打开本场已连接记录。邀请页 `viewer.role` 保留真实成员身份，管理职责仍读 `duties`。

## 2026-12-27 日程中的讲者资料（C·3、C·5）

- 日程新增主办方动作 `handouts`，传 `{ item_id, on }`。开启即确认讲者授权。返回的 `ScheduleData.handouts` 可选，按环节编号给出本次授权的 `entry_id`。旧场没有此字段，不需要补数据。
- 沿用板块附件接口。开启的日程允许本场有效成员回看资料。只有主办方能上传与撤下，活动结束后只能回看与撤下。关闭日程时暂停访问，关闭授权、删除环节、更换报告标题或讲者后旧下载地址永久失效。

## 2026-12-27 在本人选中的活动问答和找人（U02、U11、B28）

- `assistant.resolve` 可传 `event_id`，`assistant.matchEnabled` 可传 `selected_event: true`。按场核对失败时不会换到默认活动。明确选场后，会话、工具委派与历史复验保留本场授权，重新入场、关闭助手、撤回画像或推荐证据失效时不能沿用对应的旧权限。未选场的旧请求继续按原默认规则核验。
- `GET /api/conversations/:id/access` 对本人画像访谈返回 `module: "profile"`。通用访谈的 `event_id` 为 null，已选活动的访谈会用原入场编号复验。

## 2026-12-27 选中活动后复核本次入场（U02、U03、U11）

- 内部 `signup.standing` 传 `verify_event: true` 时只核对已发布且本人已入场的活动，提供活动编号、是否结束和本次入场编号。未传时仍按原规则处理主办方的草稿。

## 2026-12-27 画像访谈按本人选定的活动核验入场（U03–U07）

- `profile.interviewSelection` 可选传入 `event_id`。按本人当前入场返回 `event` 的活动编号、结束标记和本次入场编号。无权访问时 `event` 为 null 且不返回任何材料编号。不指定活动时沿用原选材响应。

## 2026-12-27 现场补签和任务确认（B10、B14）

- `GET /api/events/:id/activities/:activityId/people` 返回 `OnsitePeople`。仅本场可以补签或确认任务的现场人员能查，列表只含本次可选参与者的编号和昵称。任务确认排除自己。报名管理名单权限不变。

## 2026-12-27 活动首页助手状态（U02、U11、B28）

- `GET /api/events/:id/home` 在所有时段给出 `assistants.people` 和 `assistants.activity`，分别表示本人能否在本场新发起找人和普通问答。未发布画像只影响找人，活动结束两项均为 `false`。无法核对时返回 `assistants: null`，并在 `issues` 中标出 `assistants`。旧对话仍按原权限复核。
- 内部 `assistant.matchEnabled` 支持传 `include_activity: true`，在 `enabled` 外返回 `activity`。未传时仍只返回 `enabled`。助手服务先升级可兼容旧首页，两端均不返回助手配置和工具列表。

## 2026-12-27 活动主页破冰问答（U02）

- `PhaseGuide` 和 `MemberHome.main` 的步骤与主按钮新增 `icebreaker`，在本机打开双人问答。八个入口仍按原顺序返回，参加者页面只展示已启用的入口，`upcoming` 保留开放时间。

## 2026-12-27 画像、活动主页、推荐与反馈（B19–B32）

- `GET /api/events/:id/home` 按当前成员组装活动主页。`memberHome`、`home`、`matchEnabled` 只提供页面所需信息。板块内部的 `cards` 和 `teamContext` 重新核对可展示的队伍、作品、环节和任务。签到变化事件 `activity.checkin.changed` 只传活动编号。
- 签到、作品、打卡、抽奖可设置 `opens_at`，不传保持旧行为。活动卡片按已发布且当前开放的板块、本人会场、日程和队伍状态给出操作，实际执行仍复核。
- 本人用 `/api/me/profile/first-step` 读写第一步，选材料和照片按本人权限绑定。`publishedSummary` 只供页面汇总读取已发布名字等字段。推荐改用带读者、场次和发布版本的 `matchEvidence` 与 `matchPage`。移除旧的无读者远程接口 `publishedFacts` 和 `publishedPage`。`matchConsented` 增加本次授权标记。
- `/api/match/events/:eventId/needs` 按本场管理需要。`GET /discover` 可选自己的需要号或 `interest`，`GET /teams/:board/:team/people` 可选当前缺口序号。`POST /recommendations/:id/reaction` 记录跳过、已认识或感兴趣。`GET /api/match/people/:id` 接受 `event_id`、`recommendation_id` 和 `conversation`，不接受重复或无效条件。`/api/match/exposure` 读写免打扰和本人上限。
- 工具委派增加服务确认的 `eventId`，人物简卡增加 `recommendation_id`。旧 `about_me` 输入仍能解析，不用于解锁或推荐。`GET /api/conversations/:id/access` 复核所在活动、对话用途和当前访问。`sessionVisible`、`recommendationSource`、`feedbackSummary` 只允许对应的对话、联系或报表调用方操作。
- 见面反馈与分享意愿归本人，活动评价单独匿名统计。签到与报名对账按当次入场编号关联。新的存储沿用现有数据库、请求和缓存客户端，不向旧版推荐会话回填缺失的授权。

- 画像照片新增 `POST /api/materials/:id/review`，本人同源、无正文。可返回 `moderation` 的 `pass`、`pending`、`reject`。无审核器或服务异常为 503，未就绪或复审中为 409。原件处理失败仍用 `/complete`。访谈材料的读取需要建画像授权。
- `event.brief` 可选 `admission: true`，入场流程核对创建者账号。`admissions_closed` 与普通暂停分开。`event.retentionDue` 只给推荐和对话服务读取。联系和名单的匿名总数仍走原统计接口。

## 2026-12-27 现场活动、处置与通知（B10–B18）

- 板块增加分场签到、补录、招募缺口与申请编号、作品附件、评委和评分要求、打卡核验方式和抽奖资格解释。附件下载经活动服务复核。缺入场编号的旧数据不推定成新入场记录。
- `/api/events/:id/photos` 按广场权限返回相册。帖子举报在活动下的 `content-reports`，队伍和作品在 `activities/content-reports`。决定使用请求编号和版本，重复提交不重复处置。
- `/api/events/:eventId/notifications` 读取本人可见的通知，`GET /:id/open` 复核目标，`POST /:id/read` 和 `POST /read-all` 设置已读。通知服务内部提供 `summary`。新增 `notification.requested` 事件，沿用 `event.phase.changed` 通知切段。活动、板块和联系服务各自提供 `notificationTarget` 复核，只对获准的调用方开放。

## 2026-12-27 名单核对、报名题、当次职责与模板（B04–B08）

- `RosterEntry.applications` 列出待核对申请。管理者按申请编号确认，单学号申请人只得到自己的 `reference`。继续支持已有的四种直接核验方式。
- [报名题](src/registration-form.ts)提供三个题型、题版、草稿与提交编号。`/api/events/:id/roster/form` 管理题目，`/mine` 读本人资料，`/answers` 只供管理者。登记者在核对预填后明确提交 `confirm_prefill`。入场时缺答案返回 409 和 `registration_required`。名单内部提供 `beginRegistration` 与 `finishRegistration`，只交付可放行的编号，不转发回答。
- 报名服务的内部 `roster` 增加当次 `admission_id`。旧数据缺失时不把角色或比赛任命猜成有效。批量放行超时上限 35 秒。
- `EventCreate` 同时给 `template_id` 和 `request_id` 启用按模板建立草稿。活动下 `GET /setup` 和 `POST /setup/resume` 支持核对和续建。`POST /duplicate?request_id=…` 可重试。活动板块内部增加 `applyPreset`、`presetStatus`、`copyConfiguration`。名单服务只复制报名题配置。

## 2026-12-27 活动进场和名单用途分开（B03，移植 #53）

- `JoinPolicy` 增加 `roster`。`RosterImport.admits` 不填沿用，旧名单默认直通。`RosterSettings` 用于修改用途，概览和核验入口都返回实际设置。`RosterClaimResult.admitted` 告诉本人是否已经入场，与认领状态分开。
- 活动内部简报增加发布状态、加入方式。名单内部 `enrollment` 只返回是否配置、是否直通和核验是否就绪。`beginRosterChange` 与 `finishRosterChange` 让同一场的名单修改、发布和切换规则错开。
- `beginJoin` 返回本次普通报名所用的活动设置和一次编号，`finishJoin` 结束本次检查。切仅名单时如有进行中的申请或核对后已有新申请，要求刷新重试。编号不含用户、报名资料和名单内容。
- 沿用 D74，移除一处旧名单注释和一处访谈指引中残留的年龄要求。

## 2026-12-27 注册和个人主页按本人选择授权（D74）

- 注册只使用昵称、协议版本和可选邀请码。移除 `AgeBand`、账号的 `age_band`、内部名片的 `ageBand`、`age_restricted` 错误及 `consent.changed` 的 `guardian` 选项。下文沿用旧规则的记录只供查阅。
- `POST /me/profile/publish` 的 `public_page` 只授权本次发布，默认关闭。响应新增 `public_page` 和公开裁剪后的 `public_profile`，未公开时后者为 `null`。本人主页与访客摘要也返回 `public_page`，仅公开时提供 `share_path`。
- 主页的非本人视图隐藏原始材料和访谈出处，只返回 `source: { kind: "withheld" }`。写入事实、画布和 AI 工具输入仍使用原有出处契约。展示端使用 `ProfileFact`，`DraftProfileData` 校验本人草稿时拒绝隐藏的来源。
- 画像内部接口 `publishedAt` 增加 `public_page`，`publishedUserIds` 增加 `public_ids`。对外名单只显示本人明确公开发布的活动成员。主页、头像和联系渠道均以当前发布、读者关系及受众为准。

## 2026-12-27 活动档案沿用原时段，新增时间表和切换接口

在 `EventPhase` 增加可选主线 `guide`，档案可记录模板、时区和配置来源。`EventContext.current_phase` 使用原编号，配合 `phase_version`、`phase_gap` 和 `next_phase_at` 读同一时刻的状态。`PhaseSchedule` 提供只读视图，`SavePhaseSchedule`、`SwitchEventPhase` 以修订号防止覆盖。`event.phase.changed` 新消息带上版本，兼容旧消息。

## 2026-12-25 报名内部接口增加 `admitPending`

活动改成“直接加入”后，`event` 请 `signup` 放行待审批的人。HTTP 接口不变；“拒绝”现在把成员记成 `left`（可重新申请），不再是 `removed`。

## 2026-12-24 推荐的 AI 工具改走通用工具接口

- 删除 `MATCH_INTERNAL`。`match` 和其他服务一样用 `TOOL_INTERNAL` 提供工具，`core` 不再代为转发。页面接口和工具本身没有变化。

## 2026-12-24 活动板块拆成独立服务

- 新增 `ACTIVITY_INTERNAL`（`pool`、`projects`），这两个方法从 `EVENT_INTERNAL` 移出。
- `EVENT_INTERNAL` 新增 `standing`、`roster`、`hosts`，供活动板块确认身份和名单。
- 领域事件新增 `event.deleted`。
- `activity.*` 工具改由 `activity` 服务提供，工具本身没有变化。页面接口的地址不变。

## 2026-12-24 活动里的多种身份

- `event.ts` 新增 `EVENT_DUTIES`、`EventDuty`、`EventDuties`。`EventMember` 和公开活动的 `viewer` 加 `duties`，`OwnedEvent` 加 `is_owner`，`ActivityList` 加 `participant`、`onsite`。`role` 仍是 `organizer | member`，管理员对外按 `organizer`。

## 2026-12-23 内部接口区分只读方法

- 新增 `query()`：声明只读方法，对方暂时连不上时调用方重试一次；会写数据的仍用 `method()`。新增方法时拿不准就用 `method()`。
- `method`、`query` 从包入口导出。接口的入参和返回没有变化。

## 未发布

- 2026-12-24 新增命名空间 `activity.*`，由活动服务提供 8 个只读工具：`schedule`、`teams`、`projects`、`contest`、`games`、`mine`、`person`、`organizer`；能力目录相应增加 8 项，原来的能力“找人推荐”改叫“搜索合适的人”，“找人推荐”现在是助手的名字。`match.find` 增加可选参数 `scope`（全场、已签到、没有队伍），`EVENT_INTERNAL` 加只读方法 `pool`、`projects`。`match.event_info` 的 `starts_at`、`ends_at` 从 ISO 时间改成写好的北京时间文字（只有模型读它），修正模型把 UTC 时间直接念出来的问题。部署时要重新生成 LibreChat 配置并重跑初始化脚本。现有前端接口不变。
- 2026-12-24 新增助手服务的契约：能力目录 `CAPABILITIES`、`SaveAssistant`、`AssistantConfig`、`EventAssistants`，内部接口 `ASSISTANT_INTERNAL`；`EVENT_INTERNAL` 加只读方法 `role`。找人的工具改由 `assistant` 检查后转发，工具名称和参数不变。数据库新增 `assistant` schema 和 `agent.runtime_agents`。现有前端接口不变。
- 2026-12-23 内部接口契约按服务拆成 `internal/<服务>.ts`，导出不变。数据库表定义从 `@jiaoji/db` 搬到各服务的 `services/<名字>/src/db.ts`（从 `@jiaoji/<名字>/db` 引用），之后的迁移按服务分开。表结构没有变化。不影响前端接口。
- 2026-12-22 账号可单独部署：`IDENTITY_INTERNAL` 加 `account`、`rename`、`avatar`、`saveAvatar`、`removeAvatar`，`EVENT_INTERNAL` 加 `join`（注册时的邀请码）。不影响前端接口。
- 2026-12-22 画像可单独部署：`IDENTITY_INTERNAL` 加 `byHandle`、`defaultMatchConsent`，`EVENT_INTERNAL` 加 `currentEvent`，`PROFILE_INTERNAL` 加 `publishedUserIds`、`publishedAt`、`unpublish`、`onboarding`、`saveOnboarding`。发布画像时的默认推荐授权改为发布事务提交后记录。不影响前端接口。
- 2026-12-22 内部接口契约增加 `AGENT_INTERNAL`（对话读写）和 `TOOL_INTERNAL`（跨进程的 AI 工具清单与调用）。数据库新增 `event_chat_edits`（迁移 0012）：办活动对话里待确认的修改从 `conversations.state` 搬到活动模块自己的表。不影响前端接口。
- 2026-12-22 内部接口契约增加 `PROFILE_INTERNAL`、`MATCH_INTERNAL`，`IDENTITY_INTERNAL` 加 `matchConsented`，`EVENT_INTERNAL` 加 `activeMembers`、`matchEvent`、`context`。不影响前端接口。
- 2026-12-22 内部接口契约增加 `MATERIAL_INTERNAL` 和 `MaterialToolName`；契约方法可单独设超时。业务错误经内部接口原样带回。不影响前端接口。
- 2026-12-22 新增服务间内部接口契约 `internal.ts`（identity、event、contact）。只用于后端服务之间，不影响前端接口。
- 2026-12-22 画像只留一套发布数据（`publications`）。删除 `PublicProfile.profile`、`MAX_PROFILE_BYTES` 和接口 `GET/PUT /me/profile`；页面内容读 `GET /profiles/{handle}/page`。`DELETE /me/profile`（取消发布）不变。表 `profile_snapshots` 停止读写，数据暂时保留。
- 2026-12-22 数据库新增 `processed_events`（领域事件消费去重）。新包 `@jiaoji/service-kit` 负责把 `outbox` 投递到 Redis Streams 和按消费组消费；事件的 topic 与 payload 不变。
- 2026-12-20 推荐简卡增加可选的 `PersonBrief.page`，供界面显示封面和关于我。REST 详情增加可选的 `PersonDetail.page`，返回读者有权查看的发布画像。MCP 工具输出不包含这两个页面字段。

- 2026-12-18 画像访谈新增 `ui.confirm_avatar` 指令。头像工具只展示照片和确认卡，本人点击后才替换账号头像。
- 2026-12-18 个人联系方式增加微信二维码和社交媒体二维码上传，图片仅本人可管理，不进入 AI；数据库新增 `contact_qr_codes`。
- 2026-12-18 移除 `experience.organization`，经历以角色为标题。教育经历允许省略校名，至少提供学校、专业、学位或学习内容中的一项。

- 新增 `match.event_info`，供活动内事实问答读取活动时间、地点、报名人数和可推荐画像数；扩展 `EventContext` 提供地点和报名人数。

## 2026-12-16 · 活动发布后 AI 修改与海报背景

- `EventSettings.poster_id` 记录主办方上传的海报背景；公开活动海报经邀请码读取。
- 活动对话草稿增加 `pending_changes`、`has_poster_background` 状态；`OwnedEvent.pending` 表示待主办方核对的修改。
- 已发布活动的 AI 建议先存为对话待确认状态，主办方确认后才更新活动。

改契约的提交必须同时更新本文件，并在受影响任务的 STATUS.md 中留言。日期用绝对日期。

## 2026-12-16 · 找人结果说明

- `match.find`、`match.browse` 的工具说明明确区分可匹配画像人数与活动报名人数，避免没有可用画像时被表述成无人报名。

## 2026-12-13 · 任务 21/22 · 画像试跑后的修正

- **`ProposeResult.thin`**（`mcp/profile.ts`，增量）：这次动过的事实里内容太薄的清单（只有标题，缺 `description` / `period` / `details` / `paragraphs` 等），模型据此接着问、补完。`ui.set_stage` 切到 `review` 时结果同样带 `thin`（该工具的输出本来就是 passthrough）。
- `profile.propose` 的 `audience` 加了说明：模型一般不要填；收紧可见范围必须带本人要求收紧的原话 `quote`，否则服务端忽略并按默认保存。
- **`profile.get_context`** 增加 `readiness`（`thin | fair | good` 加缺什么、哪些太薄、给本人看的一句话；只看已确认的内容）和 `materials`（本人交过的文件、链接：状态和开头一段正文，联系方式已是占位符）。`/me/profile/draft` 同样带 `readiness`，侧栏在发布前据此提醒（不拦）。`ui.set_stage` 切到 `review` 的结果带 `readiness`。
- 工具给模型的参数说明不再含 `$ref`（服务端展开），否则真实模型不调用 `profile_propose`。

## 2026-12-12 · 任务 21/22 · 画像服务与访谈工具（D52）

- **新积木 `purpose`（这次来）**（`blocks/p3.ts`）：一句话 `statement`（≤120 字，`x-role: now`）加最多 3 个想聊的话题，每人一条，限定活动。页面上只写“这次来”，想找什么样的人属于找人模块（D22）。`P3_BLOCKS` 末尾追加。
- **`profile.propose`**（`mcp/profile.ts`，**不兼容改动**）：`add` 必须带 `origin`（`said | material | inferred`），可带 `quote`（≤200 字原话，服务端去对话记录或资料里核对，对不上按推断处理）；`src` 改为可选（缺省为本轮访谈）。`set` 可带 `origin`、`quote`；`remove.src` 可选。新增两种操作：`pick {card, choices[]}`（把本人在选项卡上点中的写进页面）和 `confirm {fact}`（本人在确认卡之后回过话才被接受）。`ProposeResult.applied[]` 增加 `needs_confirm`、`choice`、`note`。
- **`ui.*` 新增四个访谈工具**（`mcp/ui.ts`）：`ui.ask`（1–3 个问题，选项可带 `writes`，本人点选后由服务端直接写入页面）、`ui.confirm_facts`（确认卡）、`ui.show_preview`（预览卡）、`ui.set_stage`（切阶段；`publish` 不能由 AI 切）。`UiDirective` 联合增加对应四个分支。
- **新增 `PROFILE_STAGES` 与 `ProfileStage`**（`flow.ts`）：opening / experience / purpose / extras / review / publish，对应 P1–P7。
- PostgreSQL 增量迁移 `0007_builder_sessions`（并入 main 时由 0005 重编号，SQL 不变）：新增 `builder_sessions`（每人一行：阶段、已发的卡片、联系方式面板是否打开过、绑定的活动）。
- 受影响：任务 14/23（渲染 `ui.ask`、`ui.confirm_facts`、`ui.show_preview`；调用 `/me/profile/draft` 等接口）、22（Skill 与实验台工具名已一致）、20（Amber 渲染 `purpose`）、`mocks`、`tools/eval-profile`（`add` 补 `origin`）。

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
## 2026-12-12 · 任务 20 · 注册 8 个 P2 积木（原型的模块目录）

- 新增并注册：`education`（教育经历）、`awards`（奖项与证书，`kind` 区分）、`languages`（语言）、`publications`（论文）、`talks`（演讲与采访）、`repos`（开源仓库，`href` 必填）、`bookshelf`（书影音）、`places`（地点）。字段和硬规则来自 `prototypes/profile-module-selection.md`；只增不改，旧数据不受影响。
- 联系方式不进任何新积木；链接字段都是 `HttpUrl`，只放本人提交的公开地址。
- `generated/blocks/` 增加 8 个，`skills/jiaoji-profile-builder/references/blocks.md` 已重新生成。
- 影响：任务 22（Skill 可以用这些积木；学术镜头的“论文”覆盖项现在可以改用 `publications`，不必再借 `projects`，是否改由 22 决定）、任务 21（`profile.propose` 的积木类型列表变长）。

## 2026-12-12 · 任务 20 · 词块积木、`maxFacts`、`ask_me.topic`

- 新增并注册 P2 积木 `strengths`（我擅长的事，`x-role: evidence`）和 `traits`（我的特点，`x-role: style`）：每条事实是一个词（`word` ≤12 字，可带 `note`），变体 `cloud`（词块拼图）/ `chips`（标签行）。定义在 `src/blocks/p2.ts`。
- `BlockDefinition` 新增可选字段 `maxFacts`：一个积木实例最多挂几条事实。`checkProfileIntegrity` 在写入时校验，超过就拒绝（文案“积木 X 最多挂 N 条事实”）。目前只有 `strengths` / `traits` 设为 5，其余积木不变。
- `ask_me` 的 item 新增可选字段 `topic`（话题短名 ≤12 字），变体新增 `cloud`。旧数据不受影响（只增不改）。
- `generated/blocks/` 增加 `strengths`、`traits`，更新 `ask_me`（`pnpm schema:export`）。
- 影响：任务 22（Skill 的积木字典已重新生成；写词块时一词一条事实，写 `ask_me` 时尽量带 `topic`）、任务 21（`propose` 要处理 `maxFacts` 的拒绝；写入前可调用 `@jiaoji/blocks` 的 `checkComposition`）、任务 20（渲染和规则检查已实现）。各自的 STATUS 已留言。

## 2026-12-12 · 任务 20 · 注册 4 个 P2 积木

- 新增并注册 P2 积木：`stats`（数据卡，每个数字必带口径）、`ask_me`（可以问我，3–5 个破冰问题）、`stack`（技能与工具，按类别分组，熟练度三档 learning / working / strong）、`quote`（引言，本人喜欢的话；他人评价不用它）。定义在 `src/blocks/p2.ts`，`BLOCK_TYPES` 随之包含 P2；原有 13 个 P1 积木和所有字段不变（向后兼容，只增不改）。
- `generated/blocks/` 增加 4 个积木的 JSON Schema（`pnpm schema:export`）。
- 影响：任务 22（Skill 可以在访谈里使用这些积木，字段说明由 guide 自动生成；镜头的覆盖项可按需引用）、任务 21（`profile.propose` 接受新的 `block` 值；服务端按 `parseFactData` 校验）、任务 20（渲染已实现）。各自的 STATUS 已留言。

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

## 2026-12-20 · 发布画像页面快照

数据库迁移 0010_published_profile_page 为 publications 增加可空 page_data，用于保存本人确认并发布的结构化画像页面与版式。读取时撤回事实和收紧受众立即生效，旧发布记录继续兼容原版式重建。

## 2026-12-27 · 画像访谈选材

对话服务通过 `PROFILE_INTERNAL.interviewSelection` 按本人编号核对当前勾选的文件和链接，只返回材料编号。未做第一步、跳过和取消勾选时返回空列表。照片仍由本人另行选择和确认。
