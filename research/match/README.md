# 推荐选型实验

2026-12-11，任务 40。启动前在仓库根目录安装依赖。

```sh
pnpm exec tsc -p research/match/tsconfig.json
pnpm exec tsx research/match/evaluate.ts --data
```

固定种子 `4002026`，每场生成 100 份经共享 schema 校验的 profileData v2，共 300 份。导出包含 `out/profiles-v2.jsonl` 中的画像和 `out/gold.jsonl` 中的评测标签。合成角色用虚构编号，无真实姓名、联系方式或来源材料。

设置本机环境变量 `DEEPSEEK_API_KEY` 后，用 `pnpm exec tsx research/match/evaluate.ts --live` 加跑官方 API 的抽样对比。送给模型的是通过引用权限校验后的合成事实。结果在标准输出中以 JSON 返回，正式记录见[报告](report.md)。

第二版评测集（任务 41，单向找人）见 [v2/](v2/README.md)。
