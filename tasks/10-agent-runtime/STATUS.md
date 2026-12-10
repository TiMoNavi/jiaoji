# 10 · AI 运行时（LibreChat + DeepSeek + MCP 网关 + 对话代理） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

进行中。2026-12-11 已部署 LibreChat 本地联调版，代码在 `main` 的 `92dceb1`。产品使用的正式无头运行时待实现。

## 已完成

- LibreChat 管理员可从本机登录，公开注册关闭。
- DeepSeek 官方端点已接入，实际模型 ID 为 `deepseek-flash` 和 `deepseek-v4-pro`。
- 「交集本地联调」Agent 配置原生 Artifacts、三个占位 Skill 和四个 MCP 工具。已通过一轮请求验证推理流、GitHub 仓库读取、画像占位工具和 HTML Artifact。
- Windows 上 `pnpm check` 通过。本地入口 `http://127.0.0.1:3080` 的健康检查在 2026-12-11 返回 HTTP 200。

## 下一步

1. 在 `apps/api` 通过 LibreChat Remote Agents API 接通回声 Agent，由 `POST /api/conversations/{id}/turns` 输出共享 schema 定义的 SSE 事件。在转发前替换手机号、邮箱和微信号。
2. 增加 Streamable HTTP MCP 回调，校验短时 `X-Run-Id`，从委派确定用户、会话和轮次。回声工具须拿到正确身份，伪造或过期委派须被拒绝。
3. 在上述链路上补齐会话与调用审计、Redis 断线补发，再交给 14 和 21 联调。

## 阻塞与待决

（无）

## 对其他任务的请求

（无）

## 交接说明

- API 目前只有应用骨架，见 [createApp](../../apps/api/src/app.ts)。复用 [共享 SSE 契约](../../packages/schema/src/sse.ts) 和数据库中 `conversations`、`messages`、`agent_runs`、`tool_calls` 的基线。
- 本地管理员原型使用 LibreChat 的 HTML Artifacts 和 stdio MCP。产品画布由任务 14 用结构化数据实现，`material.*` 的正式外链和材料处理由任务 12 提供。管理端复现步骤见 [LibreChat 联调指南](../../infra/librechat/README.md)。
