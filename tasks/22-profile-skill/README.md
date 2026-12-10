# 22 · 画像 Skill、标杆画像与评测

> 阶段 B（不依赖服务也能先写）· 依赖：00 · 与 21、23 联调

## 目标

写出统一的画像访谈 Skill `jiaoji-profile-builder`，做出 6 个标杆画像，搭建“模拟用户 → 访谈 → 评分”的自动评测。Skill 的质量直接决定画像好不好。

## 必读

- [docs/vision.md](../../docs/vision.md)：第 3.2 节，纳瓦尔“把自己产品化”
- [02 Skill 与流程](../../docs/design/02-skill-and-flow.md)（全文）
- [01 标杆画像](../../docs/design/01-benchmark-profiles.md)（全文）
- [references/profile-template/profile-data.js](../../references/profile-template/profile-data.js)：Amber 的完整内容，是“好画像”的样子

## 范围

1. **Skill**：`skills/jiaoji-profile-builder/`
   - `SKILL.md`：身份、总规则、P0–P7 各阶段的目标和退出条件、何时调用哪个工具；
   - `references/lenses/`：职业、黑客松、学术、休闲四种镜头的提问侧重、语气和例子；
   - `references/`：evidence.md、sensitive.md、assessments.md，以及从 20 生成的 blocks.md；
   - `examples/`：从标杆画像中整理的“材料 → 对话片段 → propose 调用”样例。
2. **镜头配置**：4 份 JSON（栏目开关、改名、覆盖清单、默认模板），放进 `packages/schema` 的镜头目录。修改它们需要同步告知 00 和 21。
3. **标杆画像**：`benchmarks/{amber,hack-dev,phd,casual,thin,private}/`，按 01 第 2 节的结构准备 persona、材料、期望的 profileData、三种受众视图和评分要点。虚构人物的照片使用可商用素材，或标注“示意”。
4. **模拟用户**：`sim-participant` Skill，只在评测中使用，只能看到 persona 和材料。
5. **评测工具**：`tools/eval-profile/`：模拟用户与 builder 对话直到发布 → 自动检查（清单完成率、轮数、事实是否都有来源、有没有编造或拔高、联系方式有没有进入模型、纠正后是否真的修改）→ 生成报告。评判用的模型要与生产模型不同。

## 不做

服务端的工具实现（21、12）。联调前先用 00 的模拟数据或工具桩开发和自测。

## 负责的目录

`skills/jiaoji-profile-builder/`、`skills/sim-participant/`、`benchmarks/`、`tools/eval-profile/`、`packages/schema` 中的镜头配置文件。

## 验收

- 6 个标杆的期望 profileData 都能通过 schema 校验，并经过人工审阅。
- 在工具桩上跑完 6 个标杆，生成评测报告。联调阶段（21、12 就绪后）在真实服务上：清单完成率 ≥ 90%，没有编造，联系方式零泄露。
