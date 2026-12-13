# 办活动实验台

在 Docker 里另起一套**和正式运行时同一条链路**的环境，用真实的 LibreChat + DeepSeek 跑办活动评测：

```
模拟主办方（DeepSeek）──► lab-api：POST /api/conversations/{id}/turns（module: event）
                              │ 真实的对话运行时、Postgres、Redis
                              ▼
                        LibreChat Agent「办活动实验」（DeepSeek + jiaoji-event-planner Skill）
                              │ MCP 网关 /mcp/event（委派、审计）
                              ▼
                        真实的 event.get_draft / event.propose，以及 ui.ask_choice
```

- LibreChat 是独立实例（端口 3085，Mongo 库 `JiaojiEventLab`），不动其他容器。
- 复用主 compose 的 PostgreSQL（库 `jiaoji_eventlab`，需要先建）、Redis（库 5）、MongoDB。
- 服务名特意叫 `evlab-*`：同一个 Docker 网络里还有画像实验台的 `lab-librechat`，重名会让 DNS 在两个容器间轮流解析，一半请求打到别人的 LibreChat，表现为 API key 交替 401。
- 密钥（`MCP_SERVICE_KEY`、联调令牌、LibreChat 密钥）和登录信息都写在被忽略的 `.local/`，不入库。

## 第一次启动

从仓库根目录执行，`<主仓库>` 是有 `infra/.env`（含 `DEEPSEEK_API_KEY`）的那份检出。

1. 构建 API 镜像（需要一份已经 `pnpm install` 过的 Linux 副本）：`sh tools/eval-event/lab/build.sh <副本>`。
2. 建库：`docker exec jiaoji-postgres-1 sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "create database jiaoji_eventlab"'`，再在新库里 `create extension vector; create extension citext;`。
3. 写 `.local/lab.env`（`MCP_SERVICE_KEY`、`JIAOJI_AGENT_DEV_TOKEN` 各一个随机串，`JIAOJI_AGENT_DEV_USER_ID` 一个 UUID，`LIBRECHAT_API_KEY`、`LIBRECHAT_ECHO_AGENT_ID`、`LIBRECHAT_EVENT_AGENT_ID` 先填 `bootstrap`，`API_HOST=0.0.0.0`）和 `.local/login.json`（`{"email": "...", "password": "..."}`）。
4. 先起 API（它会在新库上跑迁移），再起 LibreChat，建用户，导入 Skill 和 Agent：

```bash
docker compose -f tools/eval-event/lab/compose.yaml --env-file <主仓库>/infra/.env up -d evlab-api
docker compose -f tools/eval-event/lab/compose.yaml --env-file <主仓库>/infra/.env up -d --wait evlab-librechat
docker exec jiaoji-event-lab-evlab-librechat-1 sh -c 'node config/create-user.js <email> "Event Lab" eventlab <密码> --email-verified=true </dev/null'
docker exec jiaoji-event-lab-evlab-librechat-1 node /app/lab/seed.mjs
docker compose -f tools/eval-event/lab/compose.yaml --env-file <主仓库>/infra/.env up -d --force-recreate evlab-api
docker restart jiaoji-event-lab-evlab-librechat-1    # LibreChat 在 API 起来之后重连 MCP
```

日志里出现 `[jiaoji-event] Tools: event_get_draft, event_propose` 和 `[jiaoji-ui] Tools: ui_request_upload, ui_ask_choice, ...` 就说明工具接通了。

## 跑评测

```bash
docker exec jiaoji-event-lab-evlab-api-1 sh -c 'cd /app && node_modules/.bin/tsx tools/eval-event/lab/drive.ts [--case casual] [--runs 2]'
```

源码目录（`tools/eval-event`、`apps/api/src`、`apps/api/test`、`packages/schema/src`、`skills`）都挂进了容器：

- 改了**评测或工具**：重启 `evlab-api` 即可；
- 改了 **Skill**：重新跑 `seed.mjs`（它会删掉旧的再导入，并签发新密钥）。重新签发后要重建 `evlab-api` 才会用新密钥（旧密钥也仍然有效，可以不换）。

对话记录写到 `tools/eval-event/.runs/lab-*/`（不入库）。宿主机偶发的 DNS 或 Mongo 超时会让某一轮失败，驱动会自动重发。

## 注意

- 选项卡是运行时自带的真实 `ui.ask_choice`（MCP 路径 `/mcp/ui`，一个问题一张卡），LibreChat 里登记为 `jiaoji-ui`；事件工具登记为 `jiaoji-event`。
- 事件流会回放整场对话的旧事件，驱动用 `Last-Event-ID` 只读本轮新事件；前端接入时也要这样，否则会把旧回复重复显示。
- 同一轮里，调用工具前后的文字会拼在一起，回复看起来像说了两遍。画像那边的结论是交给前端处理（最后一次工具调用之后的文字才是回复）。
- 停掉：`docker compose -f tools/eval-event/lab/compose.yaml --env-file <主仓库>/infra/.env down`。
