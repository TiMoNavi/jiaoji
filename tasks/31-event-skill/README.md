# 31 · 活动 Skill（想法 → 策划案）

> 阶段 E · 依赖：30（可以先用工具桩）· 与 32 联调

## 目标

写出 `jiaoji-event-planner`：主办方只说一句想法，AI 用最少的追问把它变成一份能执行的策划案和一份结构化的活动档案，并生成主视觉。

## 必读

- [docs/vision.md 第 3.1 节](../../docs/vision.md)
- [11 活动创建](../../docs/design/11-event-creation.md)
- [02 Skill 与流程](../../docs/design/02-skill-and-flow.md)：可以借鉴其中的写法，比如“一次只问一个问题”、`ui.*` 卡片

## 范围

1. **Skill**：`skills/jiaoji-event-planner/`
   - 只追问会改变方案的问题：类型、人数、时长、目标人群、产出形式；
   - 其余给出默认值，并说明理由；
   - 每确定一项就调用 `event.propose`；
   - 帮主办方定义时段和每个时段的社交目标；
   - 为本场选择或调整画像镜头（访谈问什么、展示哪些栏目）；
   - 生成活动描述（供画像 AI 理解活动语境）；
   - 主视觉：生成 prompt → `event.generate_cover` → 让主办方挑选。
2. **4 类活动各一个样例**：从一句话到完整活动档案的对话脚本。
3. **评测**：模拟主办方 + 自动检查（活动档案能否通过 schema 校验、追问轮数、有没有编造事实）。

## 负责的目录

`skills/jiaoji-event-planner/`、`skills/sim-organizer/`、`tools/eval-event/`。

## 验收

- 4 类活动的样例，都能在 8 轮以内产出合格的活动档案。
- 生成的活动描述不包含主办方没有提供的事实，例如嘉宾、人数、费用。
