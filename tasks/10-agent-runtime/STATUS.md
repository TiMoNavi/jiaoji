# 10 · AI 运行时（LibreChat + DeepSeek + MCP 网关 + 对话代理） · 进度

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

- **来自 41（2026-12-12，已自行改动，请知悉）**：[网关](../../apps/api/src/mcp/gateway.ts) 的 `AgentTool.run` 增加第三个参数 `ToolContext`（`emitUi`：向本轮 SSE 流推送经契约校验的 `ui.directive`）；`apps/api/src/mcp/ui.ts` 提供无需读数据的 `ui.*` 工具实现；`apps/api/src/index.ts` 在配置了 `DEEPSEEK_API_KEY` 和成员数据时挂载 `match.*`/`ui.*`。`infra/librechat/prepare-runtime.mjs` 增加 `jiaoji-match`、`jiaoji-ui` 两个 MCP 服务器。没有动运行中的 LibreChat 容器。

（无）

## 交接说明

- API 由 [Agent 运行时](../../apps/api/src/agent/index.ts) 接入。LibreChat 在要求 `conversation_id` 时会校验上游会话存在，因此无头请求借 `parent_message_id` 传递本轮 ID，由配置映射为 MCP 的 `X-Run-Id`。
- 任务 11 的增量迁移提供会话及账号兼容表。已配置身份模块时，Agent 使用 11 的会话认证。未配置时可通过专用本地凭据跑冒烟，生产禁用该方式。
- 本地管理员原型使用 LibreChat 的 HTML Artifacts 和 stdio MCP。产品画布由任务 14 用结构化数据实现，`material.*` 的正式外链和材料处理由任务 12 提供。管理端复现步骤见 [LibreChat 联调指南](../../infra/librechat/README.md)。
