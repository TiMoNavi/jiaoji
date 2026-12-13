# @jiaoji/schema 变更记录

改契约的提交必须同时更新本文件，并在受影响任务的 STATUS.md 中留言。日期用绝对日期。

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
