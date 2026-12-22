# 00 · 地基与契约 · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

**完成（2026-12-11）**。Windows 上 `pnpm check` 和 342 个测试通过，重新导出的 63 份 JSON Schema 与基线一致。六项 Compose 服务通过容器健康检查，业务迁移在空 PostgreSQL 16 库上创建了 21 张表。阶段 B 可以开工。

## 已完成

| 范围 | 产出 | 验证 |
| --- | --- | --- |
| 1 仓库骨架 | pnpm workspace + Turborepo；`apps/{web,api,worker,parser}`、`packages/{schema,db,policy,ui,motion,blocks}`、`mocks/`；共享 TS / ESLint / Prettier / Vitest 配置；根目录 `pnpm check` | `pnpm check` 通过；`apps/web` 能 `next build` |
| 2 `packages/schema` | 事实、受众、AI 用途、来源；profileData v2（带引用完整性校验）；积木注册表 + `x-role`；13 个 P1 积木；镜头配置（4 份内置起始版本）与活动档案；全部 MCP 工具（`event.*`、`match.*` 为占位）；SSE 事件；画布操作；API 错误格式；领域事件；`ProfileRead` / `EventRead` 接口；JSON Schema 导出到 `generated/`（63 个文件） | 29 个测试，含“generated 与源码一致” |
| 3 `packages/db` 基线 | 08 中身份、画像、材料、联系方式、对话、outbox 共 21 张表；迁移 `0000_baseline.sql`（开头创建 citext、vector 扩展） | 在空的 PGlite 库（带 pgvector）上执行成功；6 个测试 |
| 4 `packages/policy` 骨架 | `canSee`、`usableFor`、`canCite`、`filterProfile`，实现了基础规则；权限矩阵测试框架（5 种数据 × 5 种受众 × 5 种访问者 / 3 种用途） | 282 个测试 |
| 5 `infra/compose.yaml` | Postgres 16 + pgvector、Redis、SeaweedFS（S3 私有桶）、MongoDB、LibreChat、Logto；`infra/gen-env.sh` 生成本地 `.env` | 六项容器均通过健康检查 |
| 6 模拟数据 | Amber 的 v2 样例（不含二维码和邮箱）；黑客松、休闲两个虚构短样例；示例黑客松 + `EventRead` 桩；`DraftStore`（草稿读写 + `profile.*` 工具桩）；MSW handlers（草稿读写、409 冲突、活动上下文、SSE 回放与 `Last-Event-ID` 补发） | 22 个测试 |
| 7 CI | `.github/workflows/ci.yml` 跑 `pnpm check` | 仓库还没有远端，未运行 |
| 决定 | [10-decisions D9](../../docs/design/10-decisions.md)：版本、事实 ID 格式、API 前缀与错误格式、模拟 API 用 MSW | — |

## 进行中

（无）

## 阻塞与待决

- Windows 本机的 Compose 检查显示 Logto 和 SeaweedFS 容器健康，但宿主机端口未显示为已发布。任务 11 接入 Logto 或任务 12 从宿主机访问 S3 时，先核对端口映射。SeaweedFS 容器内的签名写入、读回和匿名读取返回 HTTP 403 已验证。
- **盖洛普优势（strengths）不在 Amber 样例里**：它是 P2 积木，还没注册。20 / 25 注册后再补进 `mocks/src/profiles/amber.ts`。
- **来自 22（2026-12-11）：画像去掉“本场想找”，改为“这次来”**，见 [10-decisions 的 D22](../../docs/design/10-decisions.md)。需要 00 改契约：`seeking` 积木换成新积木（实验台暂名 `purpose`，字段 `statement` 必填 ≤120、`topics` ≤3 个每个 ≤40，`scope: event`），`x-role` 由 `seek` 改为话题类角色；`flow.ts` 的 P4 和各镜头清单把 `seeking>=1` 换成新积木；同步 CHANGELOG 和 `mocks` 里的样例画像。字段定稿前可以先参考 `infra/librechat/profile-lab/state.mjs`。

## 对其他任务的请求

- **10**：LibreChat 配置已由 `92dceb1` 放入 `infra/librechat/` 并挂载。继续完成正式无头接入，并固定 LibreChat 镜像版本。
- **11**：Logto 的配置放 `infra/logto/`；固定 Logto 镜像版本。handle 保留词表在 `packages/schema/src/ids.ts`，要追加时改契约并记 CHANGELOG。
- **13**：`packages/ui`、`packages/motion` 是空壳；`apps/web/next.config.ts` 里还没接 Tailwind 的 turbopack 规则。
- **21**：`packages/policy` 只有基础规则；`builder_sessions`、RLS 需要增量迁移。
- **22**：镜头起始配置在 `packages/schema/src/lenses/*.json`，按 02 第 2.2 节的表写的，请打磨；`hackathon` 用到的 `stack`、`team` 积木还没注册（P2）。
- **90**：上线前固定 compose 中所有镜像版本。

## 交接说明

### 给阶段 B 各任务

| 任务 | 从这里开始 |
| --- | --- |
| 10 AI 运行时 | `packages/schema/src/sse.ts`（事件与线上格式 `encodeSse`）、`mcp/`（`ALL_TOOLS`、`toMcpToolName`）、`api.ts`（路由与错误格式）、`mcp/ui.ts` 的 `UiDirective`（含 `ui.save_contact_prompt`）；`apps/api/src/app.ts` 的 `createApp(modules)`；表 `conversations`、`messages`、`agent_runs`、`tool_calls` |
| 11 身份 | 表 `users`、`identities`、`consents`；`Handle`、`AgeBand`；领域事件 `consent.changed`、`account.deletion_requested` |
| 12 材料 | `mcp/material.ts`；表 `materials` 等；领域事件 `material.status.changed`；SSE `material.updated`；`apps/parser` 骨架（Python，用 uv） |
| 13 设计系统 | `packages/ui`、`packages/motion` 空壳；`apps/web` 是 Next 16.5.1 空壳 |
| 22 画像 Skill | `generated/blocks/*.schema.json`（含 `fieldRoles`、`summary`，可用来生成 blocks.md）、`generated/mcp/*.json`；工具桩：`@jiaoji/mocks` 的 `DraftStore.propose / digest` + `createEventReadStub()`；Amber 样例可作为期望 profileData 的起点 |
| 40 推荐实验 | `ProfileData`、`blockFieldRoles()`（匹配卡只按角色取字段）、`@jiaoji/policy` 的 `usableFor` / `canCite` / `filterProfile` |

### 注意事项

- **本机环境的坑**：在这台 Linux 虚拟机里，`D:` 盘挂载不支持符号链接，pnpm 无法在原地安装（报 `ENOTSUP ... symlink`）。本会话的做法是用 rsync 把 worktree 同步到 Linux 文件系统（会话临时目录）里再 `pnpm install && pnpm check`，然后把 `pnpm-lock.yaml`、`generated/`、`migrations/` 等产物拷回来。在 Windows 上直接用 pnpm 没有这个问题。**不要**为此改成 `node-linker=hoisted`。
- 改了 `packages/schema` 后要运行 `pnpm schema:export`，否则“generated 与源码一致”的测试会失败。
- 改了 `packages/db/src/schema` 后用 `pnpm db:generate` 追加迁移，不要改 `0000_baseline.sql`。并行加迁移时先 rebase 再生成，避免序号冲突。
- Amber 是真人：她的样例只在本仓库开发测试中使用，不得用于对外演示或公开截图；`references/profile-template/qr-*.png` 一律不用。
- 本任务已通过 `3ff2f6f` 合入 `main`。Compose 从 [仓库根目录的配置](../../infra/README.md) 启动。初次拉取使用了 Google 镜像缓存，之后 Redis 镜像已确认可从 Docker Hub 直拉。

## 留言 · 2026-12-12 · 来自任务 20：新增 4 个 P2 积木

任务 20 在 `packages/schema/src/blocks/p2.ts` 注册了 `stats`（数据卡）、`ask_me`（可以问我）、`stack`（技能与工具）、`quote`（引言），原有 P1 积木不变，详见 `packages/schema/CHANGELOG.md`。渲染已在 `packages/blocks` 实现，并有开发预览 `/dev/profile/blocks`。
- 请求任务 00：确认新增积木的契约（尤其 `stack.items[].level` 三档和 `quote` 与未来 `testimonials` 的边界）。
- 2026-12-12（来自任务 20）：新增 P2 积木 `strengths`、`traits`，`ask_me` 增加可选 `topic` 与 `cloud` 变体，`BlockDefinition` 增加可选 `maxFacts`（写入时校验，词块类最多 5 条）。只增不改，详见 `packages/schema/CHANGELOG.md`。契约里有可选字段 `maxFacts` 的校验，请确认没有与你的计划冲突。

## 2026-12-22 领域事件投递（13 的 M1）

- `packages/db` 新增 `processed_events` 表；新包 `packages/service-kit` 负责投递和消费 `outbox`。
- `apps/worker` 设 `EVENT_RELAY_ENABLED=1` 时运行投递器。
- 2026-12-22：API 设 `EVENT_CONSUMERS_ENABLED=1` 时消费 `account.deletion_requested`，六个模块各删自己的数据（`apps/api/src/erasure.ts`）。还没做：删 LibreChat 里的对话副本和 Logto 账号、`deletion_jobs` 进度核对、超期告警；主办过的活动保留，归属待定。
