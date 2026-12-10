# 10 · AI 运行时（LibreChat + DeepSeek + MCP 网关 + 对话代理）

> 阶段 B · 依赖：00 · 解锁：14、21，以及所有 Skill 任务的真实联调

## 目标

搭好“任何模块都能用”的 AI 底座：前端发一句话，API 服务重建上下文，交给 LibreChat 中对应的 Agent；Agent 调用 MCP 工具，回调时带着单轮委派凭证；结果通过 SSE 流回前端，并写入我们自己的会话记录。

## 必读

- [03 平台](../../docs/design/03-platform.md)：第 2、3、8 节
- [02 第 6 节：上下文管理](../../docs/design/02-skill-and-flow.md)
- [05 第 3 节：同步协议](../../docs/design/05-frontend.md)
- [08 第 2.6 节：对话与审计表](../../docs/design/08-data-model.md)

## 范围

1. **LibreChat 无头部署**：`infra/librechat/` 的配置（DeepSeek 自定义端点、Agents、Skills、MCP 服务器）；关闭画像 Agent 的网页搜索、记忆和代码解释器；服务账号和 API key；导入或更新 Agent 和 Skill 的脚本。
2. **对话代理**：`POST /api/conversations/{id}/turns` → 重建上下文 → 调用 Remote Agents API → SSE 输出（`message.*`、`tool.*`）。支持断线续传（`Last-Event-ID` + Redis 补发）。
3. **MCP 网关**：`/mcp/*` 的 Streamable HTTP 服务；**单轮委派**（run ID → 用户、会话、轮次；本轮结束或 2 分钟后失效）；服务密钥；参数按 schema 校验；`tool_calls` 审计。各模块只需注册自己的工具处理函数。
4. **上下文构建器**：一个通用框架，由各模块提供“状态块”的生成函数。
5. **用户消息过滤**：识别手机号、邮箱、微信号，替换成占位符后再转发给模型，并发出“要保存到联系方式吗？”的 `ui.directive`。
6. **会话存储**：`conversations`、`messages`、`agent_runs`；删除会话时同步删除 LibreChat 中的副本。
7. **模型路由与额度**：按任务选模型；每个用户每天的 token 上限；接入 Langfuse 追踪。
8. **视觉模型**：确认 DeepSeek 当前版本是否支持图片输入；不支持时接入境内视觉模型，对外只提供一个 `vision.describe()` 接口给 12 使用。

## 不做

具体业务工具（由 12、21 等实现）、对话界面（14）。

## 负责的目录

`apps/api/src/agent/`、`apps/api/src/mcp/`（网关部分）、`infra/librechat/`、`scripts/agents/`。

## 验收

- 一个“回声” Agent 能端到端跑通：前端（或 curl）发消息 → 流式回复 → 调用一个测试工具 → 工具拿到正确的用户身份。
- 伪造或过期的 run ID 会被 MCP 拒绝。
- 消息中的手机号在发给 LibreChat 的请求里已经被替换成占位符（用请求日志验证）。
- 断线后重连能补上漏掉的事件。
