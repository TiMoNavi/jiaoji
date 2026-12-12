# @jiaoji/schema 变更记录

改契约的提交必须同时更新本文件，并在受影响任务的 STATUS.md 中留言。日期用绝对日期。

## 2026-12-12 · 任务 41 · 找人接入主链路（D49）

- **`match.*` 占位改为稳定契约**（`src/mcp/match.ts`）：`match.find`（服务端跑流水线并直接推简卡）、`match.browse`、`match.get_person`、`match.ask_about`、`match.compare`、`match.feedback`、`match.introduce`（只生成草稿）。新增 `PersonBrief`、`PersonDetail`、`PersonFact`、`PersonCoverage`、`MatchFit`。
- **删除占位**：`match.my_edges`、`match.search`、`match.who_offers`、`match.who_seeks`、`match.set_intent`（意图理解在 `match.find` 内部完成；双盲和“谁在找我”移到后续阶段）。`match.get_person` 和 `match.compare`、`match.introduce` 的参数与输出已重写。
- **`ui.*` 新增两个工具**：`ui.show_people`（模型只传 id，卡片由服务端按权限生成）、`ui.open_person`（在对话中间打开详情）。`UiDirective` 联合增加这两个分支，`ui.open_person` 可带 `intro_draft`；SSE 的 `ui.directive` 事件随之变化。
- 受影响：任务 10（网关 `AgentTool.run` 增加第三个参数 `ToolContext.emitUi`）、14（渲染 `ui.show_people`、`ui.open_person`）、42、43、24（发送介绍请求）。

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
