# 办活动评测（任务 31）

从仓库根目录执行。检查办活动对话的两件事：**工具和检查本身对不对**（回放），**模型会不会照 Skill 做**（真实模型联调）。

## 确定性回放：不需要密钥

```bash
pnpm exec tsx tools/eval-event/run.ts            # 回放并核对 skills/jiaoji-event-planner/examples/
pnpm exec tsx tools/eval-event/run.ts --record   # 评审后更新样例
```

4 类活动各一个案例（`cases.ts`）：黑客松（信息很全，0 轮追问）、学术会议（补一轮活动安排）、休闲局（时间、地点要问，约数要确认）、论坛（报名要审核）。回放用真实的 `event.*` 工具和内存数据库，主办方说的话和 AI 的写入都是写死的脚本。每个案例检查：

- 草稿通过 schema 校验，必填项齐全，可以发布；
- 追问不超过 2 轮（主办方的消息不超过 3 条）；
- 主办方给出的事实都写对了，**没有他没提供的事实**，公开文字里没有编造的内容；
- 公开文字里没有“适合谁来”这类话，面向人群只写在它自己的字段里；
- 没有联系方式；
- 5 种编造和写联系方式的尝试（编亮点、编费用、拿 AI 自己说过的话当原话、标题里写手机号……）全被工具拒绝，草稿不变。

还有一组反向自检：把好草稿故意改坏，对应的检查必须报出来，免得检查本身失灵。

## 真实模型联调：需要密钥

```bash
EVENT_EVAL_API_KEY=… pnpm exec tsx tools/eval-event/live.ts [--case casual] [--runs 3]
pnpm exec tsx tools/eval-event/live.ts --stub    # 不用密钥，用脚本假装模型，只检查这个脚本本身
```

两个模型各自独立：模拟主办方（`skills/sim-organizer` + 案例的 `persona`，看不到 `facts`）和策划助手（`skills/jiaoji-event-planner`）。助手调用真实的 `event.*` 工具；选项卡在评测里变成文字，由模拟主办方回答。结束后用同一套检查给草稿打分。对话记录写到 `tools/eval-event/.runs/`（不入库）。

环境变量：`EVENT_EVAL_API_KEY`（或 `DEEPSEEK_API_KEY`）、`EVENT_EVAL_BASE_URL`（默认 DeepSeek）、`EVENT_EVAL_PLANNER_MODEL`、`EVENT_EVAL_SIM_MODEL`（默认同助手）。

评分全部是规则检查，没有用模型裁判：每一项都能对着“主办方真正给出的事实”核对。模拟主办方最好换一个和助手不同的模型。

## 在 LibreChat 里跑：实验台

`live.ts` 不经过 LibreChat。要走和正式运行时同一条链路（真实的 Postgres、Redis、LibreChat Agent、MCP 网关），用 [lab/](lab/README.md)：`lab/drive.ts` 让模拟主办方通过 API 和 LibreChat 里的「办活动实验」Agent 对话。

**状态**：`--stub` 已跑通；实验台（真实 LibreChat + DeepSeek）已跑通，结果见 [任务 31 的 STATUS](../../tasks/31-event-skill/STATUS.md)。
