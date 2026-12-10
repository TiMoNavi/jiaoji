# infra

| 文件 | 负责的任务 | 内容 |
| --- | --- | --- |
| `compose.yaml`、`postgres/`、`.env.example` | 00 | 本地开发环境：Postgres 16 + pgvector、Redis、SeaweedFS、MongoDB、LibreChat、Logto |
| `librechat/` | 10 | librechat.yaml、Agent 与 Skill 导入脚本 |
| `logto/` | 11 | 连接器与应用配置 |

LibreChat 本地联调的模型、画布、Skill 和 MCP 见 [联调指南](librechat/README.md)。

## 启动

```bash
sh infra/gen-env.sh               # 生成 infra/.env（含随机的 LibreChat 本地密钥）
pnpm infra:up
docker compose -f infra/compose.yaml --env-file infra/.env ps
pnpm db:migrate                    # 需要 DATABASE_URL，见 .env.example
```

Windows 上用 Git Bash 运行 `sh infra/gen-env.sh`。本地服务端口绑定到回环地址。SeaweedFS 在启动时创建 `S3_BUCKET`；客户端使用 `S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY` 和路径式寻址。

不需要 Docker 的测试（迁移、模拟 API）用 PGlite 和 MSW，`pnpm check` 即可。

| 服务 | 地址 |
| --- | --- |
| Postgres | `localhost:5432`（业务库 `jiaoji`，Logto 库 `logto`） |
| Redis | `localhost:6379` |
| SeaweedFS | S3 API `localhost:9000`，私有桶 `jiaoji-private` |
| MongoDB | `localhost:27017`（只给 LibreChat 用） |
| LibreChat | `localhost:3080`（无头运行时，不对用户暴露界面） |
| Logto | `localhost:3001`，管理台 `localhost:3002` |
