# 新增一种功能，哪些旧文件需要跟着改

2026-12-30 · [九类对照表](verification.md#新增一种内容要改几个旧文件) · [实际试加](trials.md) · [开发手册](../extending/README.md)

按每个样例的具体能力，分别数需要动的已有产品文件。同一个文件承担两件事也只算一次。新增实现、迁移新文件、测试、文档、生成目录及工具脚本不计入。下表用于估算接入范围，不能从这些数字推算工时或断定没有其他实现方式。

起点是 `00331532`，与开工时合并主线后的 `9295760c` 的应用、包和服务相同。结果对照 `bac2612d`。使用 `git show 00331532:相对路径` 或 `git show bac2612d:相对路径` 看当时的代码。清点中逐项复核了路径及计数。实际新增的补丁和手册中只有前五类的样例，后四类只做了静态估算。

## 已统一的五类

按[扩展标准](../design/21-extension-standard.md)已有能力增加一个品种，只在自己的目录内写说明以及必要的专有代码。索引由 `pnpm extensions:check` 生成。下面列的是改造之前的路径。

### 活动板块 · 18 → 0

照抽奖增加手动添加的现场玩法，含助手、复制、发布检查、首页、导出和操作。不把自动加入模板的改动算进来。

- `packages/schema/src/activity.ts`
- `packages/schema/src/internal/activity-cards.ts`
- `packages/schema/src/mcp/activity.ts`
- `services/activity/src/registry.ts`
- `services/activity/src/cards/home.ts`
- `services/activity/src/copy/configuration.ts`
- `services/activity/src/presets/status.ts`
- `services/activity/src/tools.ts`
- `services/assistant/src/capabilities.ts`
- `apps/api/src/home/guidance.ts`
- `apps/api/src/home/slots.ts`
- `apps/api/src/reports/tables.ts`
- `packages/features/activities/src/activity-panel.tsx`
- `packages/features/activities/src/manage/model.ts`
- `packages/features/activities/src/manage/panel.tsx`
- `packages/features/event/src/manage/overview-model.ts`
- `packages/features/event/src/member/navigation.ts`
- `packages/features/event/src/member/visuals.tsx`

### 小组件 · 5 → 0

照破冰增加一个本机弹窗，让休闲局从步骤里打开。未计独立持久记录。

- `packages/schema/src/phase-guide.ts`
- `services/event/src/guides.ts`
- `apps/api/src/home/guidance.ts`
- `packages/features/event/src/member/navigation.ts`
- `packages/features/event/src/member/index.tsx`

### 活动类型 · 8 → 0

以独立类型进入建场、后台和预设，保留旧版的存储约束。起草和对话提示若要点名，另改 services/event/src/draft.ts 和 packages/schema/src/mcp/event.ts。新迁移不计作旧文件。

- `packages/schema/src/common.ts`
- `packages/features/event/src/create-event/builder.ts`
- `packages/features/event/src/manage/overview-model.ts`
- `services/event/src/defaults.ts`
- `services/event/src/guides.ts`
- `services/event/src/setup/definitions.ts`
- `services/activity/src/presets/definitions.ts`
- `services/event/src/db.ts`

### 海报 · 4 → 0

以原活动海报的绘制、插画、背景上传和预览下载为例。沿用相同插画或无背景上传时可少改。

- `packages/features/event/src/poster.tsx`
- `packages/features/event/src/poster-art.tsx`
- `packages/features/event/src/poster-background.tsx`
- `packages/features/event/src/poster-dialog.tsx`

### AI 起草 · 8 → 0

以建场的一次性起草为例，包括候选字段、提示解析、路由、运行装配、请求、采纳、预览和表单入口。未计连续对话。

- `packages/schema/src/event.ts`
- `services/event/src/draft.ts`
- `services/event/src/index.ts`
- `services/event/src/main.ts`
- `packages/features/event/src/create-event/builder.ts`
- `packages/features/event/src/create-event/editor.ts`
- `packages/features/event/src/create-event/suggestion.tsx`
- `packages/features/event/src/event-form.tsx`

## 暂缓统一的四类

新增独立字段、授权来源或收件人规则仍要单独接入。若完全沿用已有的数据类型和权限，成本会低一些。

### 画像组件 · 7 → 7

独立的公益数字栏，沿用数值、标签、口径三项，与已有数字栏可同时出现。登记类型、口径检查、独立取数、默认标题、顺序与位置、目录与正文、刷卡数字位。主页与长图共用。若只算当前运行路径，可减去 `composition.ts` 的可选检查器，均为 6。兼容旧渲染器导出另加 1，不在此样例。

包含导出的 `checkComposition` 检查。只在产品源码内检查到定义与导出，未发现发布时一定会运行该检查。

两版都要改的路径

- `packages/schema/src/blocks/p2.ts`
- `packages/blocks/src/composition.ts`
- `packages/blocks/src/amber/adapter/details.ts`
- `packages/blocks/src/amber/adapter/shared.ts`
- `packages/blocks/src/amber/types.ts`
- `packages/blocks/src/amber/page.tsx`
- `packages/schema/src/match-card.ts`

### 报名题型 · 5 → 5

独立的列表多选，沿用 2–20 个选项和无序编号数组。只给主办方，或用于技能。要改类型和映射限制、设题、可选用途、勾选与历史技能回填。两版的名单校验、原题版本和历史答卷读取本来就支持这种数组。若另要求按题号给无效用途逐题报错，另改 `enrollment/targets.ts`，两边各加 1。

两版都要改的路径

- `packages/schema/src/registration-form.ts`
- `packages/features/event/src/enrollment/questions.tsx`
- `packages/features/event/src/enrollment/mapping.tsx`
- `packages/features/event/src/enrollment/fields.tsx`
- `packages/features/event/src/enrollment/reuse.ts`

### 独立通知类型 · 9 → 7

只换厅时单发独立种类、标题和操作提示，混合变更沿用改期，复用同一批收藏者、版本核对和日程实例。旧版新目的页参数和导航需要接线，新版从板块说明找入口和操作提示。若直接复用平台已有的 `activity_update` 提醒、收件人、文案与跳转，新板块只加自己的说明，现有文件改动 0。

两版均涉及的 4 份文件

- `packages/schema/src/notify.ts`
- `services/notify/src/access.ts`
- `services/notify/src/targets.ts`
- `services/activity/src/notification-availability.ts`

以前还要改

- `services/activity/src/schedule-changes.ts`
- `packages/features/event/src/member/news/index.tsx`
- `packages/features/event/src/member/news/requests.ts`
- `packages/features/event/src/member/navigation.ts`
- `packages/features/activities/src/activity-link.ts`

现在还要改

- `services/activity/src/modules/schedule/changes.ts`
- `packages/features/event/src/member/modules/schedule/index.tsx`
- `services/activity/src/modules/schedule/block.json`

### 新的推荐依据 · 15 → 15

新增一类独立署名的现场演示记录，和本场项目一样能用于对话找人，带独立资源、授权读取、署名与引用、展示时段加权、撤回复核。两版均为 6 个资源、接口和授权文件，加 9 个获取、匹配、引用和撤回文件。若只提供一条已有 `entries` 记录，可沿用已有能力。未算整张新页面或新板块。

两版均涉及的 14 份文件

- `packages/schema/src/activity.ts`
- `services/activity/src/framework.ts`
- `services/activity/src/read.ts`
- `packages/schema/src/internal/activity.ts`
- `services/activity/src/public.ts`
- `services/match/src/member-data.ts`
- `services/match/src/discovery/access.ts`
- `services/match/src/discovery/direction.ts`
- `services/match/src/dialogue/access.ts`
- `services/match/src/score.ts`
- `services/match/src/evidence/proof.ts`
- `services/match/src/evidence/reason.ts`
- `services/match/src/evidence/member.ts`
- `services/match/src/service/brief-view.ts`

以前还要改

- `services/activity/src/main.ts`

现在还要改

- `packages/service-kit/src/callers.ts`

按[已定的决定](../design/10-decisions.md)，画像需要兼容已分享的主页和长图，报名题要保留历史答卷，独立通知和新推荐依据还要明确每次谁可接收、谁可读取、何时撤回。等待产品方确认，当前没有实施这四项通用化。
