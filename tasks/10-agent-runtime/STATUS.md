# 10 · AI 运行时（LibreChat + DeepSeek + MCP 网关 + 对话代理） · 进度

## 留言 · 2026-12-18 · 对话中断状态

- 前端的整轮中断提示现在会说明，工具卡片标记完成的步骤已经执行，用户应按页面当前状态核对后再继续，避免把单步成功误认为整轮成功。

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，无头回声链路已实现并通过真实服务验收，产品模块接入与运行管理继续推进。

## 已完成

- LibreChat 管理员可从本机登录，公开注册关闭。
- DeepSeek 官方端点已接入，实际模型 ID 为 `deepseek-flash` 和 `deepseek-v4-pro`。
- 「交集本地联调」Agent 配置原生 Artifacts、三个占位 Skill 和四个 MCP 工具。已通过一轮请求验证推理流、GitHub 仓库读取、画像占位工具和 HTML Artifact。
- Windows 上 `pnpm check` 通过。本地入口 `http://127.0.0.1:3080` 的健康检查在 2026-12-11 返回 HTTP 200。
- `POST /api/conversations/{id}/turns` 经正式 Remote Agents API 流出共享 SSE。服务账号调用 DeepSeek，交集 PostgreSQL 存会话、脱敏消息、轮次、工具审计，Redis 支持 `Last-Event-ID` 补发。
- `/mcp/test` 使用 Streamable HTTP，验证服务密钥和两分钟委派。已用 [回声冒烟脚本](../../scripts/agents/smoke.mjs) 验证实际工具回调、联系方式遮蔽、补发、伪造委派拒绝和轮次结束即撤销。

## 下一步

1. 用任务 22 的画像访谈 Skill 和任务 21 的领域上下文替换回声 Agent。由任务 14 消费现有 SSE 路由。
2. 补齐模型路由、每日用量上限、Langfuse 上报和会话删除。视觉描述可复用任务 12 的可配置适配器，待提供视觉模型地址实测。

## 阻塞与待决

（无）

## 对其他任务的请求

- **来自 41（2026-12-12，已自行改动，请知悉）**：[网关](../../apps/api/src/mcp/gateway.ts) 的 `AgentTool.run` 增加第三个参数 `ToolContext`（`emitUi`：向本轮 SSE 流推送经契约校验的 `ui.directive`）；并入主分支后：沿用主分支的 `createUiTools(redis)`，`agent/index.ts` 只补“模块自己没提供的”通用 ui 工具（推荐模块提供 `ui.show_people` 等五个）；`AgentTool.run` 的第三个参数 `ctx` 可选，网关总会传；`apps/api/src/mcp/tool.ts` 提供 `agentTool` 包装；`apps/api/src/index.ts` 在配置了 `DEEPSEEK_API_KEY` 和成员数据时挂载 `match.*`。`infra/librechat/prepare-runtime.mjs` 增加 `jiaoji-match`、`jiaoji-ui` 两个 MCP 服务器。没有动运行中的 LibreChat 容器。

（无）

## 交接说明

- API 由 [Agent 运行时](../../apps/api/src/agent/index.ts) 接入。LibreChat 在要求 `conversation_id` 时会校验上游会话存在，因此无头请求借 `parent_message_id` 传递本轮 ID，由配置映射为 MCP 的 `X-Run-Id`。
- 任务 11 的增量迁移提供会话及账号兼容表。已配置身份模块时，Agent 使用 11 的会话认证。未配置时可通过专用本地凭据跑冒烟，生产禁用该方式。
- 本地管理员原型使用 LibreChat 的 HTML Artifacts 和 stdio MCP。产品画布由任务 14 用结构化数据实现，`material.*` 的正式外链和材料处理由任务 12 提供。管理端复现步骤见 [LibreChat 联调指南](../../infra/librechat/README.md)。
- 2026-12-12（任务 31 接入主链路，改动在 `apps/api/src/agent/`、`apps/api/src/mcp/ui.ts`、`infra/librechat/`）：
  - 轮次接口 `POST /api/conversations/{id}/turns` 可带 `module`（`profile` | `event`），首次决定对话类型；办活动的对话用 `LIBRECHAT_EVENT_AGENT_ID` 对应的 Agent，没配则沿用回声 Agent。
  - 对话运行时自带 `ui.*` 工具（`apps/api/src/mcp/ui.ts`）：契约里的五个工具都实现了，校验参数后发 SSE `ui.directive`，不改数据。MCP 路径是 `/mcp/ui`。
  - `prepare-runtime.mjs` 登记 `jiaoji-event`（`/mcp/event`）和 `jiaoji-ui`（`/mcp/ui`）；`seed-runtime.mjs` 导入 `jiaoji-event-planner` Skill 并创建「交集办活动」Agent，ID 写进 `LIBRECHAT_EVENT_AGENT_ID`。
  - 事件流会回放整场对话的旧事件：客户端要带 `Last-Event-ID` 只读新的，否则旧回复会重复出现。
  - 在生产里，`event.*` 工具只在配置了身份模块和 `AUTH_PUBLIC_ORIGIN` 时才注册（`apps/api/src/index.ts`）。
- 2026-12-12（集成分支 `claude/profile-service-integration-ee0b8d`）：在真实 Postgres + Redis + LibreChat + DeepSeek 上联调通过办活动对话（读写草稿、选项卡、右栏预览更新）。改动：对话 `module` 增加 `people`（找人），`agentFor` 按 `LIBRECHAT_EVENT_/PROFILE_/PEOPLE_AGENT_ID` 选 Agent，没配沿用回声 Agent。`infra/librechat/seed-runtime.mjs` 新增两个**通用助手**（画像、找人），只挂 `ui_ask_choice`，指令里写死不编造、不问联系方式、找人助手不知道现场有谁；它们是画像 Skill 和推荐工具接入前的过渡，正式接入后替换。
- 联调方式（本机 Windows + Docker）：`apps/api/test/local-server.ts` 现在有两种模式，设了 `DATABASE_URL` 就连真实 Postgres 并带上对话运行时。MCP 网关单独监听 `0.0.0.0:4010`（`MCP_PORT` 可改，4001 在本机被微信占用），主服务仍只听 `127.0.0.1`，测试登录不会暴露到局域网；LibreChat 配置用 `JIAOJI_MCP_AUTHORITY=host.docker.internal:4010` 生成（`prepare-runtime.mjs`）。启动命令见 `apps/api/test/local-server.ts` 文件头。
- 用真实 Postgres 发现的 bug：`apps/api/src/auth/store.ts` 的限流 SQL 把 `Date` 直接塞进原生 `sql`，postgres 驱动不收（PGlite 收），已改成 ISO 字符串加 `::timestamptz`。**内存库测试发现不了这类问题，新写原生 SQL 时要注意。**
- 已知问题：DeepSeek 偶尔在一轮里连发两到三张选项卡（办活动的 Skill 已要求一次一个问题，通用助手指令里也加了“每轮最多一张”，但办活动那边还会出现）。服务端还没有读对话历史的接口，网页上的记录存在本机。
