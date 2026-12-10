# @jiaoji/schema · 数据契约

**契约的唯一来源**。zod 写一份，同时用于 API 校验、MCP 工具参数、前端编辑器和 Skill 文档；`pnpm schema:export` 导出 JSON Schema 到 `generated/`（纳入版本库，测试会检查它与源码一致）。

| 文件 | 内容 | 设计文档 |
| --- | --- | --- |
| `common.ts` | 受众、AI 用途、访问者身份、年龄段、活动类型、镜头、模板、图片引用 | 08 §1、07 §1 |
| `ids.ts` | 事实短 ID（`f_` + 8 位）、积木 ID（`b_` + 6 位）、handle 规则与保留词 | D9、D4 |
| `fact.ts` | 事实、语义角色、来源、默认受众 | 08 §2.2、06 §2.1 |
| `blocks/` | 积木注册表接口、`role()` 标注、P1 积木（★）的 schema | 06 §2–3 |
| `profile-data.ts` | 版式（积木树）与 profileData v2，含引用完整性校验 | 06 §1、§4 |
| `lens.ts`、`lenses/*.json` | 镜头配置、活动档案、`EventRead.context` 的返回值；4 份内置镜头 | 02 §3、11 §2 |
| `flow.ts` | 引导流程阶段与覆盖清单状态 | 02 §2 |
| `mcp/` | `profile.*`、`material.*`、`ui.*` 的输入输出；`event.*`、`match.*` 占位 | 02 §5、11 §3、09 |
| `canvas.ts` | 画布操作（AI 写入与用户编辑共用）、`applyCanvasOps` | 05 §3 |
| `sse.ts` | SSE 事件与线上格式 | 05 §3 |
| `api.ts` | 路由前缀与错误格式 | D9 |
| `domain-events.ts` | outbox 领域事件 | 08 §2.7 |
| `read.ts` | `Viewer`、`ProfileRead`、`EventRead` 接口 | 08 §3、11 §5 |

## 改契约

1. 改源码，运行 `pnpm schema:export`；
2. 在同一个提交中更新 [CHANGELOG.md](CHANGELOG.md)；
3. 在受影响任务的 `STATUS.md` 中留言。

新增积木：在 `blocks/` 中用 `defineBlock` 定义并加入注册表（字段用 `role()` 标注 `x-role`），渲染与编辑器在 `packages/blocks`（任务 20）。

## 约定

- 字段命名：事实与 profileData 用 camelCase（前端直接消费）；MCP 工具参数、SSE、HTTP 请求体用 snake_case（与 02、05 的文档一致）。
- 联系方式（手机号、邮箱、微信号、二维码）不得出现在任何积木的 item 或 props 中。
