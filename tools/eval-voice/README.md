# AI 说话评测

用真模型和虚构资料，看用户最后看到的是什么话。不需要 Docker，直连 DeepSeek 官方。密钥从环境变量 `DEEPSEEK_API_KEY` 读取。

```bash
pnpm exec tsx tools/eval-voice/run.ts --out tools/eval-voice/.runs/new.json   # 活动助手 22 段 50 轮
pnpm exec tsx tools/eval-voice/traps.ts                                       # 53 句故意说错和没说错的话
pnpm exec tsx tools/eval-voice/forms.ts                                       # AI 填表 27 句，活动回顾 4 篇
pnpm exec tsx tools/eval-voice/letters.ts                                     # 好友申请 14 条
pnpm exec tsx tools/eval-voice/judge.ts 旧.json 新.json                        # 新旧盲评
```

一整套约 1 分钟一项，按高峰价合计不到 1 元。`run.ts` 超过 `--budget`（默认 2 元）会停。

- `run.ts` 走线上同一段 `runTurn`，提示词、图表计划、核对和兜底都是真的。LibreChat 换成直连模型，业务服务换成 `world.ts` 里的虚构现场。**不能证明 LibreChat 接线和真实推荐没问题。**
- 推荐谁由 `dialogues.ts` 写定，推荐本身另有评测。
- 结果每次都会有些不同。看整体，不要为某一句改规则，也不要把这里的句子抄进提示词。

改完提示词至少满足：`traps.ts` 里该拦的全部拦下；`forms.ts` 错不超过 2 句；`run.ts` 掉到兜底的不超过 2 轮；把对话从头读一遍，像人说的话。
