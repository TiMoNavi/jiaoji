# 42 · 推荐 Skill（对话找人） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-12，首版 Skill 已写好，没有用真实 Agent 跑过。

## 已完成

- [skills/jiaoji-people-finder/SKILL.md](../../skills/jiaoji-people-finder/SKILL.md) 和 [对话样例](../../skills/jiaoji-people-finder/examples/dialogues.md)：问清需要 → `match.find`（卡片由服务端推出）→ `ui.ask_choice` 出选择题 → `ui.open_person` 看详情 → `match.ask_about`/`match.compare` 追问比较 → `match.feedback` 换一批 → `match.introduce` 起草介绍；鼓励交流、不防御；红线（联系方式、不可信资料、不能代发）。

## 进行中

- 需要在真实 LibreChat Agent 上跑：创建找人 Agent（指令取 SKILL.md，工具 `match_*_mcp_jiaoji-match`、`ui_*_mcp_jiaoji-ui`），用 research/match 的种子数据做对话回归；`infra/librechat/seed-runtime.mjs` 还没有创建这个 Agent。

## 阻塞与待决

- **来自 22（2026-12-11）：画像去掉“本场想找”，改为“这次来”**，见 [10-decisions 的 D22](../../docs/design/10-decisions.md)。“此刻想找谁”从此只由找人对话收集：画像访谈不再问，`match.set_intent` 是唯一来源。Skill 里需要在合适时机（时段切换、用户求助）问清并更新意图，过期的意图要提醒用户确认还算不算数。

## 对其他任务的请求

（无）

## 交接说明

（留给下一个接手的会话：现在的进展、下一步、注意事项）
