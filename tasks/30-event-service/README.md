# 30 · 活动领域服务

> 阶段 E · 依赖：00、21 · 解锁：31、32、41（时段事件）
> 说明：画像模块读取活动信息的接口 `EventRead.context` 会更早用到。阶段 B–D 期间由 00 提供桩实现，本任务把它换成真实实现。

## 目标

实现活动的后台能力：活动信息和活动档案、成员与入场、邀请码、时段，以及给 Skill 用的 `event.*` 工具。

## 必读

- [11 活动创建](../../docs/design/11-event-creation.md)（全文）
- [docs/vision.md 第 3.1 节](../../docs/vision.md)
- [02 第 3 节：镜头配置](../../docs/design/02-skill-and-flow.md)：活动档案中的 `lens`

## 范围

1. **活动信息**：按 [11 第 3 节](../../docs/design/11-event-creation.md) 给 `packages/schema` 补上地点、副标题、关键词、主办方名称、名额、费用、亮点、活动安排和参与须知。公开读接口**不返回面向人群**。
2. **数据**：`events`、`event_profiles`（按版本保存）、`event_members`、`event_groups`、`event_phases_log`。
3. **活动档案**：4 种内置类型（黑客松、学术、休闲、论坛）；类型确定后自动套默认值；按 schema 校验；版本化保存。
4. **成员与入场**：邀请码（6–8 位，去掉易混淆字符，可以设置有效期和次数上限，可以作废）；直接加入或审批；退出、移出；主办方转交。
5. **时段**：手动切换，或按时间自动切换；发出 `event.phase.changed` 事件。
6. **MCP 工具**：`event.get_draft`、`event.propose`。
7. **读接口与事件**：`EventRead.context`（替换 00 的桩实现）、`EventRead.phases`；事件：`event.member.changed`、`event.phase.changed`。
8. **微信群码**（不是首版必需）：上传、过期提醒、自动隐藏。

## 负责的目录

`apps/api/src/events/`、`packages/db` 中活动相关的迁移、`packages/schema` 中活动信息和活动档案的细化（需要同步更新 CHANGELOG）。

## 验收

- 用工具脚本从零建一场黑客松：写入活动信息 → 发布 → 用邀请码加入 → 切换时段 → 画像访谈读到这场活动的简介、面向人群和镜头。
- 公开读接口的返回里没有面向人群。
- 被移出的成员拿着邀请码不能再加入。
