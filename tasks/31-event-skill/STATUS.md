# 31 · 活动 Skill（一句话 → 活动信息草稿） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，首版写完（[决定 D31](../../docs/design/10-decisions.md)），并在真实 LibreChat + DeepSeek 的实验台上跑过，修 Skill 后每个案例各 3 次，12 次里 11 次全部检查通过。

## 已完成

- `skills/jiaoji-event-planner/SKILL.md`：文案由 AI 起草、事实只照主办方说的写并带原话；用选项卡问问题和核对；发布只能人点。
- 工具 `event.get_draft`、`event.propose` 在 `apps/api/src/events/tools.ts` 实现，契约在 `packages/schema/src/mcp/event.ts`。测试 `apps/api/test/event-tools.test.ts`（11 条）：原话核对、AI 不能编事实、联系方式拦截、时间倒挂、清空、别人的对话不能用。
- 4 类活动样例在 `skills/jiaoji-event-planner/examples/`，由评测回放生成。
- 模拟主办方 `skills/sim-organizer/`；评测 `tools/eval-event/`（说明见其 README）：`run.ts` 用真实工具回放 4 个案例，每案例 24–25 项检查（可发布、追问 ≤ 2 轮、没有主办方没提供的事实、公开文字无面向人群的话、无联系方式、5 种编造尝试被拒绝），另有把好草稿改坏的反向自检；`live.ts` 让模拟主办方和策划助手两个模型对话，`--stub` 用脚本假装模型，已跑通。
- `event.get_draft` 返回 `today`，让 AI 换算“下周六”。
- 本机用 `dev:local` 的 `/api/dev/event-chat` 模拟对话和 AI 调工具，在浏览器里看过右栏预览实时更新。

## 进行中

- 工具层拦“面向”之后，在实验台上重跑论坛（`--case forum --runs 3`）。
- 每个案例只有 3 次，样本小；要有把握可以 `--runs 10`。

## 实验台结果（2026-12-11 至 12-12，真实 LibreChat + DeepSeek `deepseek-flash`）

实验台说明见 [tools/eval-event/lab/README.md](../../tools/eval-event/lab/README.md)：真实 Postgres（迁移 0000–0002 在真实库上跑通）、Redis、对话运行时、MCP 网关和 LibreChat Agent。

| 案例 | 第一轮（原 Skill，1 次） | 修 Skill 后（3 次） |
| --- | --- | --- |
| 黑客松 | 事实全对；简介里写了“面向学生和独立开发者” | 3/3 全部通过，主办方只说 1 条消息 |
| 学术会议 | 事实全对 | 3/3 全部通过；AI 不问活动安排（案例里它是可选事实） |
| 休闲局 | 事实全对 | 3/3 全部通过，追问 1 轮 |
| 论坛 | 事实全对；简介里写了“面向新能源产业链上下游” | 2/3 全部通过；第 2 次简介里又写了“面向新能源产业链” |

12 次里：没有编造、没有主办方没提供的事实、没有联系方式；追问最多 1 轮（验收线是 2 轮）。唯一的失败是论坛简介里的“面向……”，工具层的护栏当时不拦“面向”，现已加上（`event-tools.test.ts` 有测试），**这一改动之后还没在实验台上重跑**。

第一轮发现的问题和处理：

- **面向人群写进公开文字**（2 例）：Skill 里加了硬规矩；工具层加护栏，`audience` 的原话、“适合……”“欢迎……的人”出现在公开文字里就拒绝写入（`event-tools.test.ts` 有测试）。“面向……”太常见，只由 Skill 和评测把关。
- **不该问的问了**：年份、报名方式、改文案前的“可以吗”。Skill 改成：没说年份按今天之后最近的一次，报名方式默认凭码、他提到再写；同一件事只问一次；必填项齐了就收尾。
- **评测自己的 bug**：事件流回放整场对话的旧事件，驱动把旧选项卡和旧回复当成这一轮的，造成“每轮重复提问”的错觉，已用 `Last-Event-ID` 修掉。上面“修后”两行是在修好驱动之后跑的；Skill 改动和驱动修复叠在一起，不能单独归功于 Skill。
- 没有出现编造：5 种事实字段每次都写对，没有出现主办方没提供的事实、联系方式。

## 阻塞与待决

- 要在 LibreChat 里建一个「办活动」Agent：挂本 Skill，接 `event` 命名空间的 MCP，环境变量 `LIBRECHAT_EVENT_AGENT_ID`。没配时对话沿用默认 Agent。
- 选项卡和确认卡用的是 `ui.ask_choice`（现有）。任务 22 正在试验台上扩展它（多问题、`writes`、`ui.confirm_facts`、`ui.show_preview`），定型后本 Skill 的问法要跟着对一遍。
- 原话核对只认主办方消息里的逐字子串（忽略空白和标点）。“三十来人”这种约数会被接受，靠 Skill 里“先问再写”兜底，试跑时看效果。

## 对其他任务的请求

- 10：轮次接口 `POST /api/conversations/{id}/turns` 已加可选 `module`（`profile` | `event`），首次决定对话类型，办活动的对话用 `LIBRECHAT_EVENT_AGENT_ID`。这是对 `apps/api/src/agent/` 的小改动，请合并时留意。
- 14：右栏用 `apps/web/src/modules/event/event-canvas.tsx`，见 32 的交接说明。

## 交接说明

- 2026-12-10：活动功能已简化（[决定 D12](../../docs/design/10-decisions.md)），任务书已重写：不再做策划对话、策划案和主视觉生成。
- 2026-12-11：一句话起草已在任务 30 里用一次模型调用实现，提示词在 `apps/api/src/events/draft.ts`。要做多轮对话时再启动本任务。

- 2026-12-11：D31 把“对话里办活动”加了回来。任务 31 不再暂缓。
