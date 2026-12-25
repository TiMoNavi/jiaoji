# 交接：后端微服务与活动运营升级（2026-12-24）

## 要达成的目标

后端拆成清晰、可扩展的微服务，并补齐活动运营功能。用户的要求：自己决定、自己检查、自己合并，全部做完再请用户验收。用大白话汇报。纯文档改动直接推 main。

## 已经合并到 main

- 单进程模式删掉，`core` 只做页面拼装（#40）。
- 每个服务只拿自己的密钥和数据库账号，内部调用按调用方放行（#41）。
- `file` 服务：项目附件（#42）。
- `roster` 服务：主办方名单导入、核验认领、资料预填（#43）。
- 活动统计和导出（#44）。

## 还没合并（按这个顺序合）

| PR | 分支 | 内容 |
| --- | --- | --- |
| #45 | `claude/compose-smoke` | CI 的 `images` 任务把整套容器启动一遍（`scripts/smoke-compose.sh`） |
| #46 | `claude/local-harness` | 名单、数据卡片版面修复；`dev:local` 补齐新功能 |
| #47 | `claude/finalize-docs` | 进度和决定记录（D64） |

三个是叠着的（#47 包含 #46，#46 包含 #45）。六项检查全过才合：

```bash
gh pr checks 45 --repo TiMoNavi/jiaoji
```

**2026-12-25 更新**：三个 PR 的 `images` 都失败了，其余五项通过。#45 的日志显示 `agent` 容器启动即退出：`对话服务缺配置：LIBRECHAT_URL、LIBRECHAT_API_KEY、LIBRECHAT_ECHO_AGENT_ID、MCP_SERVICE_KEY、REDIS_URL`。`scripts/smoke-compose.sh` 只给了 DeepSeek 和 Logto 的假值，缺对话服务这几项。下一步：在脚本里补假值（compose 已固定 `LIBRECHAT_URL` 和 `REDIS_URL`），看 CI；后面可能还有别的缺项。修在 `claude/compose-smoke`，再合进后两个分支。

## 验证到什么程度

- 类型、代码规范、相关测试、端到端（真实 Postgres 和 Redis）在已合并的 PR 上全部通过。
- 浏览器里实测过（本机假存储、测试登录）：名单导入、发核验码、认领；项目附件上传和版本标记；统计卡片显示。
- **没验证过**：导出文件在 Excel 里打开；真实对象存储和 ClamAV 上传；真实 Logto 登录；整套容器在真实机器上跑。

## 没做的

- 主办方自定义报名表单；名单上未注册的嘉宾在活动主页展示；画像事实的 `roster` 来源标记。
- 统计里的每天新增、到场时间分布、找人次数。
- 部署和 HTTPS、监控、备份恢复演练、压测。

## 使用时要知道

- 已有的 `infra/.env` 要再跑一次（只补缺的密钥和密码）：

```bash
sh infra/gen-env.sh
```

- 附件扫描要加 `--profile files`（启动 ClamAV）。
- 远程 Docker 通道在最后几次检查时连不上，重建方法见主检出目录的 `infra/.local/docker-host.md`。
- 本地机器内存紧，整套测试并行跑会把应用弄退出；用 `--maxWorkers=1`，或交给 CI。
- 设计文档：[13 微服务](design/13-microservices.md)、[18 活动运营](design/18-event-operations.md)、[15 扩展方法](design/15-extending.md)。

## 2026-12-25 用户的新要求：创建、分享、报名、初步资料各成服务

| 服务 | 内容 | 状态 |
| --- | --- | --- |
| `onboarding` | 注册登录后填的初步资料 | [#48](https://github.com/TiMoNavi/jiaoji/pull/48)，叠在 #47 上，本地检查通过 |
| `signup` | 报名、审批、退出、成员和身份（`event_members` 整表搬走） | 未开始 |
| `share` | 凭邀请码看的活动页、名单预览、海报 | 未开始 |
| `event` | 只剩创建和管理（广场暂时留着） | — |

做 `signup` 时要注意：

- `services/event/src/service.ts` 里几乎每个操作都查 `event_members`（主办方权限、人数、我的活动、当前活动），`plaza.ts` 和 `public.ts` 也直接查。
- `EVENT_INTERNAL` 里关于成员的方法（`role`、`standing`、`roster`、`activeMembers`、`sharedEvent`、`currentEvent`、`matchEvent`、`join`、`admit`）要移到 `signup`，约十个服务要改调用方。
- `signup` 报名时向 `event` 问状态、审批方式、暂停、截止和名额；`event` 向 `signup` 问谁能管理，两者互相调用。名额校验改用 `signup` 库里按活动加锁。
- 搬表照 `services/activity/migrations/0000_activities.sql` 的做法。
