# LibreChat 本地联调

管理入口 [http://127.0.0.1:3080](http://127.0.0.1:3080)。使用虚构数据在原生管理界面验证。画布使用 LibreChat Artifacts。DeepSeek 官方接口返回的推理内容由 LibreChat 与正文分开展示。

先按照 [基础环境](../README.md) 生成 `infra/.env`，在其中设置 `DEEPSEEK_API_KEY`，再执行 `pnpm infra:up`。模型下拉菜单使用官方接口返回的 `deepseek-flash` 和 `deepseek-v4-pro`。

新环境可以交互创建本地管理员。

```bash
docker compose -f infra/compose.yaml --env-file infra/.env exec librechat node config/create-user.js admin@jiaoji.local "Jiaoji Admin" jiaoji-admin --email-verified=true
```

`node infra/librechat/seed.mjs` 读取本机忽略文件 `infra/.local/librechat-login.json` 中的 `email` 和 `password`，导入三个占位 Skill，并创建或更新「交集本地联调」Agent。

从仓库根目录登记需要读取的外链。

```powershell
powershell -NoProfile -File infra/librechat/submit-link.ps1 -Url https://github.com/deepseek-ai/DeepSeek-V3
```

在 Agent 对话里发送登记过的链接，并要求读取仓库、调用画像占位工具、以 HTML Artifact 展示结果。GitHub 支持公开账号和仓库首页。MDN、英文 Wikipedia 和 example.com 支持读取公开 HTTPS 页面。占位工具只返回状态。

## 无头回声链路

在本机忽略文件 `infra/.local/runtime.env` 中配置以下变量。两个本地联调密钥均使用随机值。

| 变量 | 本地用途 |
| --- | --- |
| `API_HOST` | Docker Desktop 从容器连到宿主机时设为 `0.0.0.0` |
| `LIBRECHAT_URL` | 默认为 `http://127.0.0.1:3080` |
| `MCP_SERVICE_KEY` | LibreChat 到交集 MCP 网关的共享服务密钥 |
| `LIBRECHAT_API_KEY`、`LIBRECHAT_ECHO_AGENT_ID`、`LIBRECHAT_EVENT_AGENT_ID` | 首次启动可用 `bootstrap` 值，初始化脚本填入真实值。后者是「交集办活动」Agent（办活动的对话用它，没配则沿用回声 Agent） |
| `JIAOJI_AGENT_DEV_TOKEN`、`JIAOJI_AGENT_DEV_USER_ID` | 仅供未启用身份模块的本地回声冒烟使用。用户 ID 为 UUID |

先生成联调配置并启动 API。

```bash
node --env-file=infra/.local/runtime.env infra/librechat/prepare-runtime.mjs
node --env-file=infra/.env --env-file=infra/.local/runtime.env --import tsx apps/api/src/index.ts
```

在另一个终端启动启用了 Remote Agents API 的 LibreChat。使用 [基础环境](../README.md) 的命令启动其余 Compose 服务。

```bash
docker compose -f infra/compose.yaml -f infra/librechat/runtime.compose.yaml --env-file infra/.env --env-file infra/.local/runtime.env up -d --wait librechat
docker compose -f infra/compose.yaml --env-file infra/.env exec librechat node config/create-user.js runtime@jiaoji.local "Jiaoji Runtime" jiaoji-runtime --email-verified=true
```

将服务账号的 `email` 和 `password` 写入本机忽略文件 `infra/.local/runtime-login.json`，然后执行初始化并重启 API。

```bash
node infra/librechat/seed-runtime.mjs
node --env-file=infra/.local/runtime.env scripts/agents/smoke.mjs
```

API 从自己的数据库重建消息历史。LibreChat 通过 `parent_message_id` 将本轮 ID 带到 Streamable HTTP 的 `X-Run-Id`。网关同时校验服务密钥，委派最长有效两分钟。Redis 保留最近 2048 条 SSE 事件，最后一条事件的一小时后过期。

## 带真服务的本机联调

`apps/api/test/local-server.ts` 设了 `DATABASE_URL` 就连真实 Postgres 并带上对话运行时（测试登录，不需要 Logto）。先 `pnpm db:migrate`，再在 `infra/.local/runtime.env` 里配好 `LIBRECHAT_*`；LibreChat 要从容器连回宿主机，所以 MCP 网关另开一个端口 `MCP_PORT`（默认 4010，监听 0.0.0.0，只有 `/mcp` 且要服务密钥），生成配置时带上 `JIAOJI_MCP_AUTHORITY=host.docker.internal:4010`。`node infra/librechat/seed-runtime.mjs` 会建回声、办活动、画像（通用）、找人（通用）四个 Agent，并把它们的 ID 写进 `runtime.env`。

## 找人链路（任务 41 / 42）

`prepare-runtime.mjs` 在 `jiaoji-event`、`jiaoji-ui` 之外再生成 `jiaoji-match`（`/mcp/match`），超时 120 秒（`match_find` 要跑整条流水线）；`ui.show_people` 等推荐侧的 ui 工具也由推荐模块提供，挂在 `/mcp/ui` 下。API 只在设置了 `DEEPSEEK_API_KEY` 和成员数据来源时才挂载这些工具：本地联调用 `MATCH_SEED_FILE`（见 [apps/api/src/match/data.ts](../../apps/api/src/match/data.ts)）加 `MATCH_EVENT_ID`，线上等 21 的 `ProfileRead`。找人 Agent 的指令取自 [skills/jiaoji-people-finder/SKILL.md](../../skills/jiaoji-people-finder/SKILL.md)，工具名形如 `match_find_mcp_jiaoji-match`、`ui_ask_choice_mcp_jiaoji-ui`。**尚未用真实 LibreChat 跑通**：本机容器由别的工作树启动，没有动它；`seed-runtime.mjs` 还没有创建找人 Agent，需要接手时补。

**画像（真 Skill）**：`prepare-runtime.mjs` 另外生成 `jiaoji-profile`（`/mcp/profile`）和 `jiaoji-material`（`/mcp/material`）两个 MCP 服务。设 `JIAOJI_PROFILE_BUILDER=1` 再运行 `seed-runtime.mjs`，会导入 [skills/jiaoji-profile-builder/SKILL.md](../../skills/jiaoji-profile-builder/SKILL.md) 并建「交集画像」Agent（工具：`profile_get_context`、`profile_get_draft`、`profile_propose`，以及 `ui_ask`、`ui_confirm_facts`、`ui_show_preview`、`ui_set_stage`、`ui_request_upload`、`ui_open_contact_settings`）；同时设 `JIAOJI_MATERIALS=1`（API 要配 `MATERIAL_PARSER_URL`）会再挂 `material_list`、`material_read`、`material_fetch_link`。没设时仍用通用画像助手。画像相关工具只在 API 同时配了数据库、登录和 `AUTH_PUBLIC_ORIGIN` 时挂载。**尚未用真实 LibreChat 跑通**（本机没有 Docker）：工具名、权限和写入规则由 `apps/api/test/profile.test.ts` 直接调工具覆盖，真实模型是否按 Skill 调用还要联调。
