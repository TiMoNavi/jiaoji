# @jiaoji/db

Drizzle schema 与迁移。基线（任务 00）包含 08 中的身份、画像、材料、联系方式、对话、outbox 六组表；活动、推荐、测评的表由各自的任务增量添加。

```bash
pnpm db:generate            # 改了 src/schema 后生成新迁移（在 migrations/ 下追加，不要改旧迁移）
pnpm db:migrate             # 对 DATABASE_URL 执行迁移
```

- 每个服务一个 schema（`identity`、`event`、`material`、`contact`、`profile`、`agent`，事件表在 `shared`），表定义在 `src/schema/namespaces.ts` 里的 schema 上。**不加跨 schema 的外键，不跨 schema 查询。**
- 受限角色见 `src/roles.ts`；每次迁移后跑 `pnpm --filter @jiaoji/db roles`。
- 测试用 `createTestDb()`（`@jiaoji/db/testing`）：PGlite 内存库，带 pgvector 和 citext，已执行全部迁移，不需要 Docker。
- 枚举取值来自 `@jiaoji/schema`，保证数据库与契约一致。
- `contact_channels` **没有 `ai_use` 列**：从结构上保证 AI 读不到联系方式。
- 行级安全（RLS）、`builder_sessions` 等由 21 增量添加。
- 多个任务并行加迁移时，合并前先 rebase 到最新 main 再 `pnpm db:generate`，避免迁移序号冲突。
