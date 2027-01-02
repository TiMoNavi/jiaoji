# LibreChat 本地联调

## 整套容器中的对话服务

以下命令在宿主机的仓库根目录运行。只在要启用真实对话的环境执行。入口不连接数据库，历史消息与 MCP 网关由对话进程管理。LibreChat 通过容器网络访问它。

1. 准备依赖后先生成本次安装的工具清单和容器配置。`prepare-runtime.mjs` 从命令环境取地址，输出到 `infra/librechat/.local/runtime.yaml`。

   ```bash
   pnpm extensions:sync
   JIAOJI_MCP_AUTHORITY=agent:4006 node infra/librechat/prepare-runtime.mjs
   ```

2. 在 `infra/.env` 选择 `LIBRECHAT_CONFIG_PATH=/app/jiaoji/.local/runtime.yaml`，给 LibreChat 和对话服务配置同一个 `MCP_SERVICE_KEY`。默认的 `librechat.yaml` 不含这套运行时接线。按[基础环境](../README.md)先启动 LibreChat。
3. 初始化器需要宿主机已有的受保护运行文件 `infra/.local/runtime-login.json` 和 `infra/.local/runtime.env`。按下方的[运行时初始化](#运行时初始化)生成助手。重跑时保留 `JIAOJI_PEOPLE_MATCH=1`，同一条命令上再加用到的开关，如 `JIAOJI_PROFILE_BUILDER=1` 和 `JIAOJI_MATERIALS=1`。缺少可选解析能力时不要启用材料工具。
4. 将生成的助手 ID、LibreChat 的 API 凭据和专用服务账号通过 `infra/.env` 提供给 `agent`，启动对话进程，再重启 LibreChat 使其读取工具。入口无需这些凭据。切勿将凭据写进终端输出、仓库或截图。
5. 发布前分别用真实 LibreChat 试画像访谈、找人和问活动。清单和权限测试不能代替这个环节。同步失败时向用户说明助手暂时不可用，其他功能照常。

## 历史开发机设置

下面的原生进程和 systemd 命令只记录原开发机的配置。新电脑克隆后没有这些服务。只想试页面时先按[根目录说明](../../README.md#在本机跑起来)启动内存版。填写模型密钥不会自动启动 LibreChat 或创建助手。

原开发机上 LibreChat 在 `http://127.0.0.1:3080`，交集 API 在 `http://127.0.0.1:4000`，Web 在 `http://127.0.0.1:3109`。服务由 `jiaoji-librechat.service`、`jiaoji-api.service` 和 `jiaoji-web.service` 管理，数据库、Redis、MongoDB 也以本机服务运行。

检查现有服务：

```bash
systemctl is-active jiaoji-api jiaoji-librechat jiaoji-web postgresql redis-server mongod
curl -fsS http://127.0.0.1:4000/api/health
curl -I http://127.0.0.1:3080/
curl -I http://127.0.0.1:3109/
```

本机服务配置位于忽略文件 `infra/.env`、`infra/.local/runtime.env` 和 LibreChat 自己的运行目录。不要提交或输出这些文件中的密钥。首次安装时，按 [基础环境](../README.md) 安装依赖并准备数据库，再准备运行配置：

```bash
node --env-file=infra/.local/runtime.env infra/librechat/prepare-runtime.mjs
node --env-file=infra/.local/runtime.env scripts/dev.mjs
```

生产环境里每个服务进程通过自己的运行服务加载 `infra/.env`、`infra/.local/runtime.env` 和身份服务配置。本机已安装的服务可用 `systemctl status jiaoji-api jiaoji-librechat jiaoji-web` 查看（2026-12-24 起 `apps/api` 只剩页面拼装，按单进程装好的旧 `jiaoji-api` 服务要换成逐个服务启动）；不要为联调重复启动同一端口上的进程。

本地 LibreChat 管理员可在 LibreChat 页面创建。`node infra/librechat/seed.mjs` 读取 `infra/.local/librechat-login.json`，导入占位 Skill 并创建或更新「交集本地联调」Agent。

从仓库根目录登记需要读取的外链：

```powershell
powershell -NoProfile -File infra/librechat/submit-link.ps1 -Url https://github.com/deepseek-ai/DeepSeek-V3
```

在 Agent 对话里发送登记过的链接，并要求读取仓库、调用画像占位工具、以 HTML Artifact 展示结果。GitHub 支持公开账号和仓库首页。MDN、英文 Wikipedia 和 example.com 支持读取公开 HTTPS 页面。占位工具只返回状态。

## 运行时初始化

在 `infra/.local/runtime.env` 配置运行时所需变量。两个本地联调密钥均使用随机值。

| 变量 | 本地用途 |
| --- | --- |
| `API_HOST`、`API_PORT` | API 监听地址和端口 |
| `MCP_HOST`、`MCP_PORT` | 旧本机联调的 MCP 网关监听地址和端口 |
| `JIAOJI_MCP_AUTHORITY` | LibreChat 访问 MCP 网关时使用的主机和端口 |
| `LIBRECHAT_URL` | LibreChat 地址，默认为 `http://127.0.0.1:3080` |
| `MCP_SERVICE_KEY` | LibreChat 到交集 MCP 网关的共享服务密钥 |
| `LIBRECHAT_API_KEY`、`LIBRECHAT_ECHO_AGENT_ID`、`LIBRECHAT_EVENT_AGENT_ID` | 初始化脚本写入的 LibreChat API 密钥和 Agent ID |
| `JIAOJI_AGENT_DEV_TOKEN`、`JIAOJI_AGENT_DEV_USER_ID` | 未启用身份模块的本地回声冒烟测试令牌和 UUID 用户 ID |

初始化器从本机忽略文件 `infra/.local/runtime-login.json` 读取服务账号，从 `infra/.local/runtime.env` 读取原有初始化状态。容器不会自动加载这两个文件。从完整的项目根目录运行，首次启用前完成上面的容器配置。

```bash
pnpm extensions:sync
JIAOJI_PEOPLE_MATCH=1 node infra/librechat/seed-runtime.mjs
```

初始化脚本还会把服务账号写成 `LIBRECHAT_SERVICE_EMAIL`、`LIBRECHAT_SERVICE_PASSWORD`。对话服务用它登录 LibreChat，按本场需要的工具清单同步助手（见 [17 第 8 节](../../docs/design/17-assistants.md)）。需要独立同步时，若缺少服务账号、服务不可用或清单校对不一致，暂停这次对话，其他功能照常。每次读取和操作都要重新核对本场许可。

清单从各板块说明生成到 `packages/schema/src/generated/extensions/assistant-tools.json`。发布新版本或更新说明后需要重新生成。从完整项目根目录运行，保留初始化脚本同目录的 `assistant-tools.mjs`、项目内的 Skill 目录和本机忽略的运行配置。若清单另存，以环境变量 `JIAOJI_ASSISTANT_TOOLS` 指定清单的绝对路径。清单不含用户数据。

初始化脚本会创建或更新回声、办活动、画像通用助手和找人通用助手。回声脚本 `scripts/agents/smoke.mjs` 只适用于未启用身份模块的开发 API。生产模式会关闭开发 Bearer token，应通过 LibreChat 登录和真实对话验证。

对话服务用自己的记录重建消息历史。LibreChat 通过 `parent_message_id` 将本轮 ID 带到 Streamable HTTP 的 `X-Run-Id`。网关同时校验服务密钥，委派最长有效四分半钟（一轮对话最长四分钟）。Redis 保留最近 2048 条 SSE 事件，最后一条事件的一小时后过期。

## 历史测试入口的本机联调

`apps/api/test/local-server.ts` 设置 `DATABASE_URL` 后连接真实 Postgres 并启用对话运行时（测试登录，不需要 Logto）。先运行 `pnpm db:migrate`，再在 `infra/.local/runtime.env` 配置 `LIBRECHAT_*`。MCP 网关通过本机监听地址提供服务，配置 `JIAOJI_MCP_AUTHORITY` 指向该地址。`node infra/librechat/seed-runtime.mjs` 创建回声、办活动、画像通用助手和找人通用助手，并把 Agent ID 写进 `runtime.env`。

## 历史本机测试链路（任务 41 / 42）

`prepare-runtime.mjs` 在 `jiaoji-event`、`jiaoji-ui` 之外生成 `jiaoji-activity`（`/mcp/activity`，活动现场的查询工具）和 `jiaoji-match`（`/mcp/match`），超时 120 秒（`match_find` 要跑整条流水线）；`ui.show_people` 等推荐侧的 UI 工具也由推荐模块提供，挂在 `/mcp/ui` 下。API 只在设置了 `DEEPSEEK_API_KEY` 和成员数据来源时才挂载这些工具：本地联调用 `MATCH_SEED_FILE`（见 [services/match/src/data.ts](../../services/match/src/data.ts)）加 `MATCH_EVENT_ID`，线上等 21 的 `ProfileRead`。找人 Agent 的指令取自 [skills/jiaoji-people-finder/SKILL.md](../../skills/jiaoji-people-finder/SKILL.md)，工具名形如 `match_find_mcp_jiaoji-match`、`ui_ask_choice_mcp_jiaoji-ui`。

**画像（真 Skill）**：`prepare-runtime.mjs` 另外生成 `jiaoji-profile`（`/mcp/profile`）和 `jiaoji-material`（`/mcp/material`）两个 MCP 服务。设 `JIAOJI_PROFILE_BUILDER=1` 再运行 `seed-runtime.mjs`，会导入 [skills/jiaoji-profile-builder/SKILL.md](../../skills/jiaoji-profile-builder/SKILL.md) 并建「交集画像」Agent；同时设 `JIAOJI_MATERIALS=1`（API 要配 `MATERIAL_PARSER_URL`）会再挂 `material_list`、`material_read`、`material_fetch_link`。没设时仍用通用画像助手。画像相关工具只在 API 同时配了数据库、登录和 `AUTH_PUBLIC_ORIGIN` 时挂载。画像 Skill 与推荐逻辑的内容应谨慎修改，工具权限和写入规则由 `apps/api/test/profile.test.ts` 覆盖，模型是否按 Skill 调用需通过 LibreChat 实际对话联调。
