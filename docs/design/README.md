# 交集 · 产品设计方案（v2）

> 2026-12-10。本阶段聚焦**用户画像**。活动创建和推荐只定接口与架构，细节以后展开。
> **另起炉灶**：这是全新的仓库。旧项目留在原仓库 `D:\code\WechatDeveloper\jiaoji-profile`，只读，新代码不引用、不沿用它的架构（见 [10 · D1](10-decisions.md)）。

## 两份参考

| 参考 | 位置 | 用来定什么 | 不定什么 |
| --- | --- | --- | --- |
| **个人画像模板**（Amber 个人说明书） | [`references/profile-template/`](../../references/profile-template/README.md)：`standalone.html`、`profile-data.js`、`module-map.png` | **画像的信息结构**：12 个模块，“我是谁 / 我能干嘛 / 怎么合作”的组织方式 | 视觉风格；它缺的部分（本场想找、可以问我、外链兴趣、按受众显示……）见 [06](06-blocks-and-templates.md) 第 5 节 |
| **首页**（同频 Team Matcher） | [`references/homepage/`](../../references/homepage/README.md)：Next.js 源码、动效组件、V2–V6 设计记录、截图 | **美术与动效**：配色、字体、材质、动效语言、AI 形象 | 业务流程和文案中的演示数据 |

## 一句话

每个模块都是同一种形态：**AI 对话 + 画布（Canvas）+ Skill + MCP 工具 + 领域服务**。画像和找人是这样的模块；活动创建更轻，是一张表单加 AI 起草（见 [11](11-event-creation.md)）。模块之间只通过公开的数据契约和事件通信。

## 文档地图

| # | 主题 | 文档 |
| --- | --- | --- |
| — | 项目全局与交接：意图、进度、缺口（先读这个） | [../handoff.md](../handoff.md) |
| 1 | 标杆画像（示例模板，同时作为评测基线） | [01-benchmark-profiles.md](01-benchmark-profiles.md) |
| 2–3 | 统一 Skill 与引导流程 | [02-skill-and-flow.md](02-skill-and-flow.md) |
| 4 | 平台搭建：LibreChat、DeepSeek、视觉模型、外链、文档、登录 | [03-platform.md](03-platform.md) |
| 5 | 测评（替代盖洛普，选填） | [04-assessments.md](04-assessments.md) |
| 6–7 | 前端：引导流程、对话与历史、画布 | [05-frontend.md](05-frontend.md) |
| 8 | 积木模块与模板 | [06-blocks-and-templates.md](06-blocks-and-templates.md) |
| 9 | 分享与联系方式 | [07-sharing-and-contacts.md](07-sharing-and-contacts.md) |
| 10 | 数据库与权限分层 | [08-data-model.md](08-data-model.md) |
| — | 推荐架构（只定框架和接口） | [09-recommendation.md](09-recommendation.md) |
| — | 活动创建与活动主页 | [11-event-creation.md](11-event-creation.md) |
| — | 报名后的手机端活动主页（样稿，2026-12-26 产品方确认） | [mockups/event-home.html](mockups/event-home.html) |
| — | 停点批复：产品方对各阶段成果的答复 | [../reviews/stop-1.md](../reviews/stop-1.md) |
| — | 画像变成页面：现状、图片来源、组件缺口、实现计划 | [12-profile-to-page.md](12-profile-to-page.md) |
| — | 微服务架构：前后端拆分、数据归属、迁移路线（目标架构） | [13-microservices.md](13-microservices.md) |
| — | 活动板块：开源项目调研与接入方式（建议稿） | [14-activity-options.md](14-activity-options.md) |
| — | 在现有后端上新增和修改功能（改表、加工具、加服务、分库） | [15-extending.md](15-extending.md) |
| — | 活动功能规划：签到、日程、组队、作品、挑战等（建议稿） | [16-activity-plan.md](16-activity-plan.md) |
| — | 活动助手：可配置的助手与能力（第 1 步已实现） | [17-assistants.md](17-assistants.md) |
| — | 活动组织：名单导入与核验、角色、附件、统计，以及服务怎么拆（建议稿） | [18-event-operations.md](18-event-operations.md) |
| — | 现在的后端架构（按代码核对）和已复现的逻辑问题 | [19-as-built.md](19-as-built.md) |
| — | 完整产品规划：办活动为底座，画像和找人为核心，发现页和后端升级步骤 | [20-product-plan.md](20-product-plan.md) |
| — | 已拍板的决定 | [10-decisions.md](10-decisions.md) |

## 总体架构

> 下图是起步时的单体 API 架构。2026-12-22 决定改为微服务（D57），目标架构和迁移步骤见 [13](13-microservices.md)。

```
                     ┌──────────────────────── 前端（自研，不改 LibreChat UI）───────────────────────┐
                     │  工作台壳：对话栏 │ 画布   ·  历史会话  ·  引导流程  ·  公开主页（SSR）        │
                     │  画布插件：profile-canvas │ people-canvas                                        │
                     └───────────────▲──────────────────────────────────▲───────────────────────────┘
                                     │ HTTPS + SSE                      │
                     ┌───────────────┴──────────────── TS API ──────────┴───────────────────────────┐
                     │ 身份/会话 · 对话代理 · 画布同步 · 权限决策（Policy）· 审计 · 事件总线（outbox）   │
                     ├──────────────┬───────────────┬───────────────┬──────────────┬────────────────┤
                     │ profile 服务  │ material 服务  │ contact 服务   │ event 服务    │ match 服务      │
                     │ 事实·版式·版本 │ 文件·链接·照片 │ 渠道·交换授权   │（后续）       │（后续，独立部署）│
                     └──────┬───────┴──────┬────────┴───────┬───────┴──────┬───────┴───────┬────────┘
                            │ MCP（每模块一个 namespace）    │               │               │
                     ┌──────▼──────────────▼────────────────▼───────────────▼───────────────▼────────┐
                     │ LibreChat（无头，仅作 Agent 运行时）：Agents API · Skills · MCP 客户端 · 文件解析   │
                     │   模型：DeepSeek（对话/工具调用）· 视觉模型（照片/截图）· 向量模型（索引）        │
                     └────────────────────────────────────────────────────────────────────────────────┘
       存储：Postgres（业务主库 + pgvector） · 对象存储（文件/照片，私有桶） · Redis（会话/限流/SSE 扇出）
       辅助：Crawl4AI/Firecrawl 自部署（网页抓取） · Docling/MarkItDown（文档解析） · 身份中心（OIDC）
```

### 模块契约（解耦的关键）

每个模块对外只暴露以下四样东西：

| 契约 | 说明 | 画像模块示例 |
| --- | --- | --- |
| **Skill** | 怎么和人聊 | `jiaoji-profile-builder` |
| **MCP 工具 namespace** | AI 能做的事，由 API 服务校验后执行 | `profile.*`、`material.*` |
| **画布插件** | 前端渲染与编辑组件，读写本模块的草稿 | `profile-canvas` |
| **读接口 + 领域事件** | 给其他模块用的数据，按用途过滤 | `ProfileRead.facts(owner, purpose, viewer)`；`profile.published`、`profile.fact.changed` |

**其他模块不读本模块的表。** 推荐模块只订阅 `profile.*` 事件，再按 `purpose=match` 调用读接口，拿到的是已按权限裁剪过的事实（见 [08](08-data-model.md)）。所以以后换推荐算法，画像模块不用改。

### 工作台壳是共用的

找人与画像共用同一个工作台壳，包括对话、历史、附件、画布、SSE 和断线续传。新增模块 = 新 Skill + 新 MCP namespace + 新画布插件 + 一条路由。

## 关键决策一览

| 决策 | 选择 | 理由（详见各文档） |
| --- | --- | --- |
| 技术栈 | **TypeScript 全栈**（pnpm monorepo）；只有文档解析和网页抓取用 Python 工作节点 | 积木 schema 用一份 zod 定义，同时生成前端编辑器、API 校验、MCP 工具参数和 Skill 文档；首页参考、LibreChat、Logto、MCP SDK 都是 TS 生态 |
| LibreChat 的用法 | **无头运行时**，不改它的 UI | 它的 UI 是通用多模型客户端，用户体系在 MongoDB，与我们的权限模型冲突；维护 fork 的升级成本高；在微信内置浏览器里太重 |
| 前端 | 自研：Next.js + 首页参考的设计令牌和动效组件；对话部分用 assistant-ui，画布编辑用 Puck | 视觉统一到首页；公开主页需要 SSR（微信首屏）；Puck 的 JSON 格式适合让 AI 和人共同编辑 |
| 画像存储 | **事实 + 版式**分开存，对外交换 profileData | 字段级权限必须落在“事实”上；版式只引用事实 ID |
| 权限 | 两条轴：**人能看到**（受众）× **AI 能用**（用途） | “推荐能用但不能展示”这类需求必须用两条轴表达 |
| 联系方式 | 独立服务，加密存储，永不进模型 | 泄露代价最高 |
| 测评 | IPIP 公有领域题库（大五、品格优势）+ O\*NET 兴趣量表；盖洛普和 MBTI 只支持自填 | 版权 |
| 登录 | 身份中心 Logto 统一微信/手机号/邮箱登录，OIDC 下发给 API 服务 | 微信登录、多端绑定、日后接入其他系统 |
| 推荐 | **单向找人**：意图理解 → 需求推理 → 概念图谱、向量、全文召回 → 需求推理出若干角度和各自的判断标准 → 模型逐条打分并摘原文、另给实力可信度 → 每次最多 4 人、各角度轮流取 → 代码打分与曝光控制 → 引用与摘录校验（D41、D47） | 关键词相近不等于有价值；防止少数人被推荐爆。见 [09](09-recommendation.md) |

## 分期

| 期 | 交付 | 完成标准 |
| --- | --- | --- |
| P0 地基 | 身份中心、API 服务、数据库、对象存储、LibreChat 无头部署、MCP 骨架 | 登录后能和一个空 Agent 对话；MCP 回调带身份 |
| P1 画像 MVP | 统一 Skill（职业镜头）、文件和链接解析、事实与版式存储、画布（manual 版式）、发布 | 用 Amber 的材料走完全流程，生成的主页和标杆版对照达标 |
| P2 体验 | 引导前端、历史会话、积木编辑、4 种镜头、照片、测评、联系方式交换、分享卡 | 4 个标杆画像全部能由 Skill 重建 |
| P3 推荐接入 | 推荐模块读接口和事件订阅、索引任务、找人工作台 | 300 份合成画像上的离线评测 |
| P4 活动 | 建活动表单、固定模版的活动主页与海报、邀请码（见 [11](11-event-creation.md)） | — |

## 合规底线（贯穿所有模块）

- **《个人信息保护法》**：注册时告知并取得同意；画像的“用于推荐”单独授权，可以随时撤回；提供导出和删除。
- **未成年人**：未满 14 周岁者的个人信息属于敏感个人信息，需要监护人同意。v1 不开放未满 14 周岁的注册；14–17 周岁有额外的可见范围限制（见 [10 · D5](10-decisions.md)）。
- **数据境内存储**：发给境外服务（例如 Firecrawl 云服务、Jina）前需要单独评估。默认全部自部署或使用境内服务。
- **域名备案**：微信登录、JS-SDK 分享和公众号网页授权都要求已备案的域名。
