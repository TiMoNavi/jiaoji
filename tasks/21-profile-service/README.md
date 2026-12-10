# 21 · 画像领域服务（结构化文本、版本、发布、权限）

> 阶段 C · 依赖：00、10（MCP 网关）、11（用户） · 解锁：23、24、25、30、41

## 目标

实现画像的“结构化文本”核心：事实 + 版式的存储、AI 和人共同编辑、版本与发布、两条轴的权限，以及给其他模块用的读接口和事件。

## 必读

- [08 数据模型与权限](../../docs/design/08-data-model.md)（全文）
- [02 第 2–6 节](../../docs/design/02-skill-and-flow.md)：流程状态、镜头、工具、上下文
- [05 第 3 节：同步协议](../../docs/design/05-frontend.md)

## 范围

1. **存储**：`facts`、`fact_revisions`、`layouts`、`publications`、`profile_heads`；活动覆盖层（scope = `event:<id>`）。
2. **编辑**：`propose` 操作（增、改、删事实和积木），按积木 schema 校验；生成差异；写入修订记录（记录是谁改的：用户还是 AI 的哪一轮）；与用户的手动编辑合并，冲突时以用户为准。
3. **流程状态**：`builder_sessions`：阶段、覆盖清单（按镜头计算）、待确认条目；提供给 10 的上下文构建器使用的“状态块”。
4. **MCP 工具**：`profile.get_context`、`profile.get_draft`、`profile.propose`、`profile.polish`、`profile.set_strengths`、`profile.request_review`。
5. **发布**：冻结事实的修订号和版式的修订号；**撤回事实、收紧受众立即生效**，不等重新发布；版本历史和回滚。
6. **权限**：完善 `packages/policy`：`CanSee`、`UsableFor`，未成年人的上限，事件范围；**权限矩阵测试**（数据类型 × 五种受众 × 三种用途）；为 `facts` 表开启行级安全，作为纵深防御。
7. **读接口与事件**：`ProfileRead.facts(owner, purpose, viewer?, event?)`；outbox 事件：`profile.fact.changed`、`profile.published`、`profile.withdrawn`。
8. **导出与删除**：响应 11 发出的注销事件，删除本模块的数据；导出 profileData。

## 不做

画像页面的渲染（20）、Skill 内容（22）、联系方式（24）。

## 负责的目录

`apps/api/src/profile/`、`packages/policy/`（规则实现与测试）、`packages/db` 中画像相关的增量迁移。

## 验收

- 用 MCP 工具（脚本模拟 AI 调用）从空白开始，写出 Amber 的完整 v2 画像，并成功发布。
- 发布后修改草稿，公开页不受影响；撤回某条事实，公开页立即不再显示。
- 权限矩阵测试全部通过；读接口在 `purpose=match` 时不会返回仅限 `build` 的事实。
