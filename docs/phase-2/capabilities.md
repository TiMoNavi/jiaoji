# 第一版能力验收对照

编号对应[开发步骤](../product/plan.md)。每项写出能做什么、虚构样例和可重跑的检查。构建和浏览器测试用本机进程，服务端测试里的外部服务用明确的替身。真实模型和真实设备另计。

| 编号 | 在产品里能做什么 | 样例与检查 |
| --- | --- | --- |
| R07 | 主办方、参加者和访客都打不开正式环境的开发预览。开发者在本机可显式启用。 | [开关组合](../../apps/app/test/preview.test.ts)、[正式构建请求](../../apps/app/test/pages/production.mjs)、[虚构人物和组件预览](../../apps/app/test/pages/previews.mjs) |
| B09 | 主办方能核对、编辑或切换五段，随时恢复自动，过期修改会被挡住，活动结束进入回顾。 | [河岸共创日与旧晚宴](../../services/event/test/fixtures/phase-samples.ts)、[六种主线](../../services/event/test/guides.test.ts)、[时间边界](../../services/event/test/phase-clock.test.ts)、[读写和通知](../../services/event/test/phase-service.test.ts)、[真实网关并发](../../scripts/e2e/phases.mjs) |
| D74、B21 基础权限 | 报名不采集出生信息。每次发布单选是否对外公开，关闭后旧链接和场外名单不显示本人，图里不回填私人草稿。 | [虚构注册](../../services/identity/test/registration.test.ts)、[发布](../../services/profile/test/publication.test.ts)、[受众](../../packages/policy/test/matrix.test.ts)、[保留真实出处](../../mocks/test/draft-store.test.ts)、[两个屏宽](../../apps/app/test/pages/visibility.mjs) |
| B01 | 创建者可自己填表、请助手起草、改草稿，再亲自发布。链接、海报和邀请码属于同一场，换下来的号码不会分配给其他场次。 | [虚构建场、并发及旧库](../../services/event/test/publish.test.ts)、[起草超时和邀请](../../apps/api/test/publish-invite.test.ts)、[活动接口](../../apps/api/test/events.test.ts) |
| B02 | 重新申请按本次时间排队，重复点不会多占名额。移出拦住再加入，放回时不带回原职责，活动一结束就停止新入场。 | [报名时间与权限](../../packages/policy/test/event.test.ts)、[审批与重试](../../services/signup/test/admission.test.ts)、[虚构的最后一席、放回和职责](../../apps/api/test/signup-admission.test.ts) |
| U01 | 受邀者注册或登录后回原场，名单核验目标保留，批准后无需先做画像。没指定活动就看本人的活动。 | [回跳规则](../../packages/web-kit/test/invite-return.test.ts)、[两宽新老账号、审批和退出](../../apps/app/test/pages/invite-return.mjs)、[浏览器与本机网关联调](../../apps/app/test/pages/invitation-live.mjs) |
| B03 | 直接、审批和仅名单能分别搭配直通或只填资料。冲突会被挡住，核验成功不代表已入场。重复申请不多占席位。 | [虚构名单](../../services/roster/test/fixtures/enrollment.ts)、[入口互斥](../../services/event/test/enrollment.test.ts)、[多实例确认](../../services/roster/test/claim-confirm.test.ts)、[五处页面](../../apps/app/test/pages/enrollment.mjs)、[旧库升级](../../scripts/e2e/enrollment-upgrade.test.mjs)、[真实网关](../../scripts/e2e/enrollment.mjs) |
| B04 | 手机号、邮箱、学号加核验码、单学号、个人链接都能核验。只交学号时允许同一行有多个申请，现场核对后只批准一人。 | [同名不同账号](../../services/roster/test/student-applications.test.ts)、[两宽认领](../../apps/app/test/pages/manual-claims.mjs)、[五种方式](../../scripts/e2e/registration-roster.mjs) |
| B05 | 主办方可设短文本、单选、多选，参加者能先存草稿。换题后旧答卷不能替代新答案。 | [题版与重试](../../services/roster/test/forms-versions.test.ts)、[保密](../../services/roster/test/forms-privacy.test.ts)、[批量核验](../../services/roster/test/registration-hold.test.ts)、[拦截漏答](../../services/signup/test/registration.test.ts)、[跨服务](../../scripts/e2e/registration-forms.mjs) |
| B06 | 创建者分配管理员、工作人员、评委等职责。离开后再来要重新指派。 | [角色与重新入场](../../apps/api/test/event-roles.test.ts)、[指定评委](../../services/activity/test/contest-roles.test.ts)、[真实网关](../../scripts/e2e/registration-roles.mjs) |
| B07 | 按六种模板带出默认板块，缺配置可补，没准备好的板块可关闭。 | [六套样例](../../services/activity/test/fixtures/preset-samples.ts)、[组合和重复操作](../../services/activity/test/presets.test.ts)、[中断和恢复](../../services/event/test/preset-drafts.test.ts) |
| B08 | 创建者能把自己的旧活动复制为新草稿，保留连接和题目，清掉旧场身份、凭证、内容与成绩。 | [复制样例](../../services/activity/test/fixtures/copy-samples.ts)、[新编号与冲突](../../services/activity/test/copy-configuration.test.ts)、[跨服务并发重试](../../scripts/e2e/preset-drafts.mjs) |
| B10 | 主办方改日程，成员按会场收藏、扫码签到，工作人员可补签。过期码与重复扫码不会增加记录。 | [双会场和补录](../../services/activity/test/schedule-checkin.test.ts)、[调场](../../services/activity/test/schedule-changes.test.ts) |
| B11 | 队长能写缺口，成员可申请或取消。两人抢最后一席时只通过一人。 | [组队样例](../../services/activity/test/fixtures/team-room.ts)、[重申和并发](../../services/activity/test/team-recruitment.test.ts) |
| B12 | 可按个人或队伍交作品、补充缺口和附文件。上传失败能重试，未就绪或已撤下的附件不能下载。 | [虚构作品](../../services/activity/test/fixtures/project-samples.ts)、[上传](../../services/file/test/project-upload.test.ts)、[下载](../../services/activity/test/project-download.test.ts) |
| B13 | 投票和评委评分分别按资格核对，不能给自己投或评。公布后保留成绩。 | [评委职责](../../services/activity/test/contest-roles.test.ts)、[评分和票数](../../services/activity/test/contest-evaluation.test.ts) |
| B14 | 主办方可设三种打卡方式，按签到和任务条件抽奖。没有合适人选时会解释原因，作废可补抽。 | [奖池与打卡](../../services/activity/test/tasks-draws.test.ts)、[资格变化](../../services/activity/test/onsite-eligibility.test.ts) |
| B15 | 管理者可发公告、管理广场和相册，限制发帖时仍可允许成员评论。 | [样例](../../services/event/test/fixtures/plaza.ts)、[广场与公告](../../services/event/test/plaza-notices.test.ts) |
| B16 | 成员可举报帖子、队伍和作品。管理者决定保留或撤下，原作者和举报人各看自己的处理结果。 | [帖子](../../services/event/test/moderation.test.ts)、[板块](../../services/activity/test/moderation.test.ts)、[撤下后各入口](../../services/activity/test/moderation-surfaces.test.ts) |
| B17 | 参加者查看本场通知，单条或全部设为已读。失效目标不给旧内容，断开后恢复投递不重复。 | [个人通知](../../services/notify/test/inbox.test.ts)、[复查目标](../../services/notify/test/targets.test.ts)、[补投](../../services/notify/test/redis.test.ts) |
| B18 | 报名结果、公告、调场、切时段、入队申请和处理、介绍和回应、举报处理按本人身份送达。 | [三人两场](../../scripts/e2e/inbox.mjs)、[九类通知](../../scripts/e2e/inbox.test.mjs)、[介绍](../../services/contact/test/notifications.test.ts) |

## 怎么复查

- R07 按[测试说明](../../apps/app/test/pages/README.md)运行。正式构建用进程内路由器，模拟登录请求头。只验证预览隔离和正常产品路由。
- B09 执行 `pnpm --filter @jiaoji/event test --maxWorkers=1`。时段操作会写入真实内存数据库，使用可控时钟和模拟成员身份。六套主线样例核对 240 格里的重点位置。每格是否开放和本人完成状态在 U02 验收，不由时段表决定。真实网关走[独立联调](../../scripts/e2e/README.md)。
