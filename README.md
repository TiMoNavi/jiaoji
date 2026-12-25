# 交集（代号）

线下活动里的 AI 画像与找人工具。地基与契约（任务 00）已完成，各模块按 [tasks/](tasks/README.md) 并行推进。

```bash
corepack enable          # 启用 package.json 中固定的 pnpm 版本
pnpm install
pnpm check               # 格式、lint、类型检查、测试（合并前必跑）
sh infra/gen-env.sh && pnpm infra:up   # 本地依赖服务（Docker），见 infra/README.md
```

| 目录 | 内容 |
| --- | --- |
| [CLAUDE.md](CLAUDE.md) | 给 AI 编码助手的项目说明：心智模型、实现思路、不可违反的规则 |
| [docs/vision.md](docs/vision.md) | **项目意图**：活动创建、用户画像、推荐三条主线，以及整体实现思路 |
| [tasks/](tasks/README.md) | **任务分解**：20 个可以并行推进的任务，每个都有任务书和进度文件，方便分给多个会话 |
| [docs/design/](docs/design/README.md) | **设计方案**：架构、Skill 与流程、平台、测评、前端、积木、分享、数据库、推荐、活动创建，以及[已拍板的决定](docs/design/10-decisions.md) |
| [references/](references/README.md) | 两份参考：[画像模板](references/profile-template/README.md)（定信息结构）和[首页](references/homepage/README.md)（定美术与动效） |
| 旧项目 | 保留在原仓库 `D:\code\WechatDeveloper\jiaoji-profile`，只读，不沿用、不迁移 |
| `apps/`、`services/`、`packages/`、`mocks/`、`infra/` | 代码（`services/` 是十一个后端服务，`apps/api` 只做页面拼装，`apps/gateway` 是唯一入口）：目录规划见 [决定 D2](docs/design/10-decisions.md)，版本与约定见 [决定 D9](docs/design/10-decisions.md)；数据契约见 [packages/schema](packages/schema/README.md) |
