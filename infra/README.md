# infra

| 文件 | 负责的任务 | 内容 |
| --- | --- | --- |
| `compose.yaml`、`postgres/`、`.env.example` | 00 | 本地开发环境：Postgres 16 + pgvector、Redis、SeaweedFS、MongoDB、LibreChat、Logto |
| `librechat/` | 10 | librechat.yaml、Agent 与 Skill 导入脚本 |
| `logto/` | 11 | 连接器与应用配置、验证码模拟服务 |

LibreChat 本地联调的模型、画布、Skill 和 MCP 见 [联调指南](librechat/README.md)。

## 启动

CI 的 `images` 任务会用 [scripts/smoke-compose.sh](../scripts/smoke-compose.sh) 把整套容器启动一遍。

**只有一个 compose 文件** `infra/compose.yaml`（2026-12-21 由原来的 5 个合并而成）。核心服务默认启动，实验台和可选服务按 profile 启用。

```bash
sh infra/gen-env.sh               # 生成 infra/.env：所有密钥都是随机值，compose 里不写默认密码
pnpm infra:up                      # 核心 6 项，等健康检查通过
pnpm infra ps                      # pnpm infra = docker compose -f infra/compose.yaml --env-file infra/.env
pnpm db:migrate                    # 需要 DATABASE_URL，见 .env.example
pnpm infra:down                    # 停掉所有 profile 的容器，数据卷保留
```

| profile | 服务 | 用途 |
| --- | --- | --- |
| （默认） | postgres、redis、storage、mongodb、librechat、logto | 运行所需的基础设施 |
| `parser` | clamav、parser | 材料解析；parser 由 `apps/parser/Dockerfile` 构建，端口 4052 |
| `profile-lab` | lab-librechat（3081）、lab-preview（3082），以及 clamav、parser | [画像实验台](librechat/profile-lab/README.md) |
| `event-lab` | evlab-librechat（3085）、evlab-api（4100） | [办活动实验台](../tools/eval-event/lab/README.md) |
| `identity-mock` | verification | [Logto 短信/邮件回调模拟](logto/README.md) |

例：`pnpm infra --profile parser up -d --wait`。

- **联调真实运行时**（原 `librechat/runtime.compose.yaml`）：在 `infra/.env` 里设 `LIBRECHAT_CONFIG_PATH=/app/jiaoji/.local/runtime.yaml` 和 `MCP_SERVICE_KEY`，再 `pnpm infra:up`。
- **隔离的试跑环境**（原 `librechat/profile-trial`）：同一份 compose 换项目名和端口，数据卷互不相干。复制 [trial.env.example](trial.env.example) 为 `infra/.local/trial.env`，然后：

  ```bash
  docker compose -f infra/compose.yaml -p jiaoji-trial --env-file infra/.env --env-file infra/.local/trial.env --profile parser up -d --wait
  ```

- **镜像版本**都已固定（LibreChat v0.8.9、Logto 1.47.0、ClamAV 1.5.5 等），升级时改 compose 里的默认值，或在 `.env` 里覆盖 `*_TAG`。
- **端口**都只绑 127.0.0.1，可用 `*_PORT` 覆盖。

Windows 上用 Git Bash 运行 `sh infra/gen-env.sh`。SeaweedFS 在启动时创建 `S3_BUCKET`；客户端使用 `S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY` 和路径式寻址。

## 整套应用在容器里跑

`pnpm infra --profile app up -d --wait` 启动迁移、入口、七个业务组和后台任务。迁移完成后包括基础设施共 15 个常驻进程，详见[部署清单](../docs/design/13-microservices.md)。

- **已有的 `infra/.env`**：再跑一次 `sh infra/gen-env.sh`，保留原密钥，补齐缺项并刷新调用方摘要。其他新变量对照 `.env.example`。
- **本机用 HTTP 地址登录**要设 `NODE_ENV=development`，镜像默认是 `production`，只接受 HTTPS。
- **对话服务有先后顺序**：它要 LibreChat 的密钥和 Agent ID，而 LibreChat 要连上它的 MCP 地址。先起 LibreChat，在宿主机的项目根目录运行 `pnpm extensions:sync` 生成本版完整工具清单，再按[助手配置](librechat/README.md)运行 `infra/librechat/seed-runtime.mjs`，把得到的 ID 写进配置，起对话服务，再重启一次 LibreChat。生成运行配置时设 `JIAOJI_MCP_AUTHORITY=agent:4006`。

## 本机直接跑代码

`pnpm infra:up` 起基础设施，`pnpm dev` 在本机起全部后端进程和前端，改代码自动重启；只起一部分用 `node scripts/dev.mjs event identity`。前端经网关（4200）访问后端。只调界面、不想装 Docker 时用 `pnpm --filter @jiaoji/api dev:local`（内存数据库、测试登录）。
- **材料解析**另开 `--profile parser`；ClamAV 和解析器合计要两三 GB 内存。

不需要 Docker 的测试（迁移、模拟 API）用 PGlite 和 MSW，`pnpm check` 即可。

| 服务 | 地址 |
| --- | --- |
| Postgres | `localhost:5432`（业务库 `jiaoji`，Logto 库 `logto`） |
| Redis | `localhost:6379` |
| SeaweedFS | S3 API `localhost:9000`，私有桶 `jiaoji-private` |
| MongoDB | `localhost:27017`（只给 LibreChat 用） |
| LibreChat | `localhost:3080`（无头运行时，不对用户暴露界面） |
| Logto | `localhost:3001`，管理台 `localhost:3002` |
