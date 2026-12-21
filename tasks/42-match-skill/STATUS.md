# 42 · 推荐 Skill（对话找人） · 进度

## 留言 · 2026-12-18 · 活动事实和话题切换

- Skill 增加优先处理活动事实问题的规则，先调用 `match.event_info`，并在新问题到来时停止延续旧的找人任务。
- 尚未用真实 LibreChat Agent 回归时间、地点、报名数查询及话题切换。

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 留言 · 2026-12-16 · 报名数与可匹配人数

- Skill 明确 `match.find`、`match.browse` 只统计有可见画像且同意匹配的成员。空结果不能说成无人报名，报名数以活动名单面板为准。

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

## 2026-12-20 · 画像卡片和介绍

从简卡直接按成员 ID 打开详情及介绍草稿。对话内主动调用 match.introduce 仍生成可编辑草稿，用户在前端复核并确认后才会发送。MCP 模型输出不含页面快照。
