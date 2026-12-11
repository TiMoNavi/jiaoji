# 31 · 活动 Skill（一句话 → 活动信息草稿） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，首版写完（[决定 D31](../../docs/design/10-decisions.md)）：Skill 和工具已有，还没在真实 LibreChat + DeepSeek 上试跑。

## 已完成

- `skills/jiaoji-event-planner/SKILL.md`：文案由 AI 起草、事实只照主办方说的写并带原话；用选项卡问问题和核对；发布只能人点。
- 工具 `event.get_draft`、`event.propose` 在 `apps/api/src/events/tools.ts` 实现，契约在 `packages/schema/src/mcp/event.ts`。测试 `apps/api/test/event-tools.test.ts`（11 条）：原话核对、AI 不能编事实、联系方式拦截、时间倒挂、清空、别人的对话不能用。
- 4 类活动样例在 `skills/jiaoji-event-planner/examples/`，由评测回放生成。
- 模拟主办方 `skills/sim-organizer/`；评测 `tools/eval-event/`（说明见其 README）：`run.ts` 用真实工具回放 4 个案例，每案例 24–25 项检查（可发布、追问 ≤ 2 轮、没有主办方没提供的事实、公开文字无面向人群的话、无联系方式、5 种编造尝试被拒绝），另有把好草稿改坏的反向自检；`live.ts` 让模拟主办方和策划助手两个模型对话，`--stub` 用脚本假装模型，已跑通。
- `event.get_draft` 返回 `today`，让 AI 换算“下周六”。
- 本机用 `dev:local` 的 `/api/dev/event-chat` 模拟对话和 AI 调工具，在浏览器里看过右栏预览实时更新。

## 进行中

- 在真实模型上跑评测：`EVENT_EVAL_API_KEY=… pnpm exec tsx tools/eval-event/live.ts`。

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
