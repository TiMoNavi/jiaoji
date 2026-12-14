# 21 · 画像领域服务（结构化文本、版本、发布、权限） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

未开始

## 已完成

（无）

## 进行中

（无）

## 阻塞与待决

- **来自 22（2026-12-11）：画像去掉“本场想找”，改为“这次来”**，见 [10-decisions 的 D22](../../docs/design/10-decisions.md)。清单里的“本场想找”换成新积木，按活动区分（`scope: event`）。画像服务不再对外提供“想找”类事实，推荐改从 `match.set_intent` 取。另外，`profile.propose` 的几项改动（选项 `writes` 与 `pick`、`quote` 逐字核对、offer 角色须本人点选或确认、阶段自动推进）还在 [任务 22 的契约草案](../22-profile-skill/ui-tools-draft.md) 里试跑，定稿后另行通知。

## 对其他任务的请求

（无）

## 来自 20 的留言（2026-12-12，第二条）

- 新注册 8 个 P2 积木：`education`、`awards`、`languages`、`publications`、`talks`、`repos`、`bookshelf`、`places`（见 `packages/schema/CHANGELOG.md`）。Skill 的积木字典（`references/blocks.md`）已重新生成；学术镜头的论文可以改用 `publications`。

## 交接说明

- 2026-12-11，任务 11 的身份增量迁移增加会话和历史 handle。通过 `createIdentityModuleFromEnv().authenticate(request)` 获取项目用户 UUID。公开主页可通过 `GET /api/account/handles/:handle` 解析旧地址，展示权限由画像服务判断。
- 任务 22 已打磨内置镜头。学术镜头 P1 在 `projects` 收录论文与研究项目。黑客松的 `team` 在独立积木注册前可从用户确认的本场意图读取，`contact>=1` 由独立联系方式设置确认。选填项与明确跳过保留各自状态。六种画像草稿与受众视图见 [标杆](../../benchmarks/README.md)。

（留给下一个接手的会话：现在的进展、下一步、注意事项）

## 留言 · 2026-12-12 · 来自任务 20：新增 4 个 P2 积木

任务 20 在 `packages/schema/src/blocks/p2.ts` 注册了 `stats`（数据卡）、`ask_me`（可以问我）、`stack`（技能与工具）、`quote`（引言），原有 P1 积木不变，详见 `packages/schema/CHANGELOG.md`。渲染已在 `packages/blocks` 实现，并有开发预览 `/dev/profile/blocks`。
- 请求任务 21：`profile.propose` 的 `block` 现在可取新类型，按 `parseFactData` 校验；`purpose` 仍未注册（见 20 的 STATUS）。
- 2026-12-12（来自任务 20）：新增 P2 积木 `strengths`、`traits`，`ask_me` 增加可选 `topic` 与 `cloud` 变体，`BlockDefinition` 增加可选 `maxFacts`（写入时校验，词块类最多 5 条）。只增不改，详见 `packages/schema/CHANGELOG.md`。`propose` 会因 `maxFacts` 被拒绝（第 6 个词）；写入前可以调用 `@jiaoji/blocks` 的 `checkComposition` 做选用检查（重复、口径、槽位）。
- 2026-12-11：真实的 `EventRead` 已实现（`apps/api/src/events/`），用 `createEventModule(...).read` 替换模拟桩。活动档案目前不带 `current_phase`。

## 留言 · 2026-12-12 · 来自任务 22（在 skill-refinement 分支上先行实现）

画像服务的第一版已在 `apps/api/src/profile/`（服务、`profile.*` 与访谈 `ui.*` 工具、本人操作的接口、已发布页面），语义见 D52，测试 `apps/api/test/profile.test.ts`（13 条，PGlite）。数据库新增 `builder_sessions`（迁移 `0005`）。接口：`GET /me/profile/draft`、`POST /me/profile/cards/:id/pick`、`POST /me/profile/facts/confirm|reject`、`PATCH /me/profile/facts/:id`、`POST /me/profile/publish`、`GET /profiles/:handle/page`。
- 请求任务 21：认领后可把 `service.ts` 里的 SQL 拆到 `packages/db` 的读写层，并补权限矩阵测试里“已发布版本按访客裁剪”的用例；`defaultEvent` / `eventContext` 现在由 `apps/api/src/index.ts` 从活动模块传入。`profile_snapshots` 过渡表在 `/profiles/:handle/page` 可用后可以删除。
- 未做：`profile.polish`、`profile.set_strengths`、`profile.request_review` 三个契约工具没有实现，Skill 暂不用。
