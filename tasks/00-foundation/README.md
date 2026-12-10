# 00 · 地基与契约

> 阶段 A · **必须最先完成** · 依赖：无 · 完成后解锁全部阶段 B 任务

## 目标

把“大家都要依赖的东西”一次定好：仓库骨架、共享数据契约、数据库基线、本地开发环境、模拟数据和协作规则。完成后，其他会话可以各自开工而不互相等待。

## 必读

- [CLAUDE.md](../../CLAUDE.md)
- [设计总览](../../docs/design/README.md)
- [10-decisions](../../docs/design/10-decisions.md)：D2 技术栈和目录
- [06 积木](../../docs/design/06-blocks-and-templates.md)、[08 数据模型](../../docs/design/08-data-model.md)、[02 第 3、5 节](../../docs/design/02-skill-and-flow.md)、[11 第 2 节](../../docs/design/11-event-creation.md)
- [references/profile-template/profile-data.js](../../references/profile-template/profile-data.js)

## 范围

1. **仓库骨架**：pnpm workspace + Turborepo；`apps/{web,api,worker,parser}` 和 `packages/{schema,db,policy,ui,motion,blocks}` 的空壳；TypeScript、ESLint、Prettier、Vitest 的共享配置；根目录 `pnpm check`。
2. **`packages/schema`（契约的唯一来源）**：
   - 事实（Fact）、受众、AI 用途、来源；
   - profileData v2：组装视图；
   - **积木注册表接口**和 `x-role` 语义角色；先定义 P1 必做积木（★）的 schema；
   - 镜头配置、活动档案；
   - 所有 MCP 工具的输入和输出 schema（`profile.*`、`material.*`、`ui.*`；`event.*` 和 `match.*` 先写占位）；
   - SSE 事件类型（`message.*`、`tool.*`、`canvas.patch`、`ui.directive`、`checklist`）；
   - 导出 JSON Schema，供 Skill 文档和 LibreChat 使用。
3. **`packages/db` 基线**：按 08 建好身份、画像、材料、联系方式、对话、outbox 这几组表的 Drizzle schema 和第一条迁移。活动和推荐的表由各自的任务建。
4. **`packages/policy` 骨架**：`CanSee`、`UsableFor` 的函数签名和权限矩阵测试的框架；完整规则由 21 补齐。
5. **开发环境 `infra/compose.yaml`**：Postgres 16 + pgvector、Redis、SeaweedFS（S3 兼容）、MongoDB、LibreChat、Logto（只要能启动起来，具体配置由 10、11 完成）。
6. **模拟数据**：
   - 把 Amber 的 `profile-data.js` 转成 profileData v2 的样例；
   - 再写 2 个短样例（黑客松、休闲）；
   - 模拟 API（MSW handlers），覆盖画像草稿的读写、SSE 回放；
   - `EventRead.context` 的桩实现：固定返回一场示例黑客松的活动档案。画像相关任务在 30 完成之前都靠它运行。
7. **CI**：GitHub Actions 跑 `pnpm check`（等仓库有了远端再启用）。

## 不做

具体业务逻辑、页面、Skill 内容。

## 负责的目录

根目录配置、`packages/schema`、`packages/db`（基线）、`packages/policy`（骨架）、`infra/compose.yaml`、`mocks/`、`.github/`。

## 本任务要定的事（写进 10-decisions）

- Next.js、Hono、Drizzle、zod 等的具体版本。Next.js 与首页参考保持一致，并阅读 `node_modules/next/dist/docs/` 中关于破坏性变更的说明。
- 事实 ID 的格式（短 ID 的生成规则）。
- API 的路由前缀和错误格式。
- 模拟 API 的方案（MSW 或独立的 mock server）。

## 验收

- `pnpm i && pnpm check` 通过；`docker compose up` 后所有服务健康。
- `packages/schema` 能校验 Amber 的 v2 样例；JSON Schema 能导出。
- 数据库迁移能在空库上执行成功。
- `tasks/README.md` 中各个阶段 B 任务需要的契约都已经存在。
