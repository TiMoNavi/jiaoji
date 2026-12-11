# 画像评测

从仓库根目录执行。回归使用确定性预录访谈和工具调用，调用真实的 `DraftStore`、共享 schema 和 `policy`。

```powershell
pnpm exec tsx tools/eval-profile/run.ts
pnpm exec tsx tools/eval-profile/generate-blocks.ts --check
```

评审确认后，用 `pnpm exec tsx tools/eval-profile/run.ts --record` 更新基线。积木定义变动后用 `pnpm exec tsx tools/eval-profile/generate-blocks.ts` 更新字典。

模拟参与者只读取当前案例的 persona 和 materials。压测脚本中的工具回放是固定输入。真实模型联调时，将回放替换为两次独立调用：模拟参与者按 persona 作答，访谈 Agent 根据 Skill 和工具响应继续。模型裁判需选择与访谈 Agent 不同的服务和模型，输入只包含已遮蔽材料、候选画像和评分依据。真人材料维持私有评测，取样人工核对。
