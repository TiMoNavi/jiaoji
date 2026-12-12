# 10 · 已拍板的决定

> 2026-12-10。用户授权由设计方自行决定的事项，以及另起炉灶带来的基础选择。推翻某项决定时，在本文件追加一条记录，写明原因，不要直接删掉旧条目。

## D1 另起炉灶

- 新项目在全新的仓库 `D:\code\WechatDeveloper\jiaoji` 中开始。旧项目（Go 后端、旧前端、旧 Skill、旧文档）原样留在 `D:\code\WechatDeveloper\jiaoji-profile`，**只读**。新代码不 import、不复制其中的实现。
- 可以从旧项目中借鉴的只有“经过验证的做法”，并且需要在新文档中重新写明，例如：MCP 回调带单轮委派凭证、推荐理由必须引用可核验的出处。
- 新仓库只带入两样东西：设计方案（`docs/design/`）和两份参考（`references/`）。

## D2 技术栈：TypeScript 全栈

| 层 | 选择 |
| --- | --- |
| 仓库 | pnpm workspace + Turborepo |
| Web | Next.js（版本与首页参考一致）、Tailwind v4、radix-ui、class-variance-authority、lucide-react、motion |
| API | Hono（Node）：REST + SSE + MCP（Streamable HTTP，使用官方 TypeScript SDK） |
| 数据库 | PostgreSQL 16 + pgvector；ORM 用 Drizzle；迁移由 Drizzle 管理 |
| 队列 | BullMQ + Redis（解析、抓取、编译、通知、清理） |
| Python 工作节点 | Docling（文档）、Crawl4AI（网页），以内网 HTTP 服务的形式供 API 调用 |
| 测试 | Vitest（单元、权限矩阵）、Playwright（端到端、截图对比） |
| AI 运行时 | LibreChat（无头），模型 DeepSeek `deepseek-v4-flash` |

**理由**：积木和 profileData 的 schema 只用 zod 写一份，同时生成前端编辑器、API 校验、MCP 工具参数和 Skill 中的字段说明。首页参考、LibreChat、Logto 和 MCP SDK 也都属于 TS 生态。

### 目录

```
apps/
  web/            Next.js：引导流程、工作台、历史、公开主页
  api/            Hono：REST、SSE、MCP（/mcp/profile、/mcp/material、/mcp/ui）
  worker/         BullMQ 任务
  parser/         Python：Docling、Crawl4AI
packages/
  schema/         profileData、事实、积木、镜头、量表的 zod 定义 → 导出 JSON Schema
  blocks/         积木：schema + 渲染 + 编辑 + guide.md
  ui/             设计令牌和基础组件（从 references/homepage 提炼）
  motion/         动效组件（从 references/homepage 提炼）
  policy/         权限判定（纯函数，前后端共用，附权限矩阵测试）
  db/             Drizzle schema 与迁移
skills/
  jiaoji-profile-builder/
benchmarks/       6 个标杆画像（见 01）
infra/            compose、librechat.yaml、Logto、解析服务
references/       两份参考（只读）
docs/design/      本设计方案
```

## D3 身份中心：Logto

- 自部署 Logto 开源版，作为唯一的 OIDC 提供方。备选是 Casdoor。
- **登录方式按资质依赖程度逐步上线**：
  1. **手机号 + 短信验证码**：P0 就上，只依赖短信签名和模板；
  2. **邮箱**：给学术会议和海外用户；
  3. **微信网页授权（服务号）和微信扫码登录（开放平台网站应用）**：资质到位后，在 Logto 中启用对应的连接器即可，业务代码不用改。
- **在微信资质到位之前，分享靠图片**：分享卡和活动二维码都不依赖 JS-SDK。

## D4 主页地址（handle）

- **注册时自动生成**：名字拼音或英文名 + 4 位随机字符，例如 `amber-7k2q`。
- **可以改**：3–24 位，只能用小写字母、数字和连字符；保留词表（`admin`、`api`、`e`、`p`……）不可用；**每 30 天只能改一次**；旧地址在 90 天内自动跳转到新地址。

## D5 未成年人

- 注册时填写出生年份，只保存年龄段（`under14 | 14to17 | adult`），不保存具体年份。
- **未满 14 周岁**：v1 不开放注册，提示“需要监护人同意”。以后如果有学校类活动的需求，再做监护人同意流程。
- **14–17 周岁**：
  - 画像事实的受众最高为 `event`，不能设为 `public` 或 `members`；
  - 联系方式最高为 `connected`；
  - 主页不允许搜索引擎收录；
  - 推荐只在活动内进行，不参与跨活动推荐。

## D6 视觉

- **设计令牌、字体和动效全部来自首页参考**（见 [05](05-frontend.md) 第 7 节）。不再另做一套风格。
- Amber 模板原有的“飞书文档”风格保留为一个可选主题 `doc`，不作为默认样式。

## D7 测评的首发范围

- P2 先做 **优势卡片排序** 和 **Mini-IPIP 大五快测**，以及“盖洛普 / MBTI 自填”。
- IPIP 品格优势问卷、O\*NET 职业兴趣和“朋友眼中的我”放到之后。

## D8 仓库保持私有

`references/` 中有两类不适合公开的内容：

- **商业模板代码**：首页基于 Shadcn UI Kit 的 Signalry 模板；
- **Amber 的个人材料**：包括真实的联系二维码，只限授权范围内使用。

如果以后要开源，需要先移除或替换这两部分。

## D9 地基：版本、短 ID、API 格式、模拟方案（2026-12-10，任务 00）

### 版本

| 依赖 | 版本 | 说明 |
| --- | --- | --- |
| Node.js | 24（`engines` ≥ 22.12） | `.nvmrc` |
| pnpm / Turborepo | 10.34 / 2.11 | `packageManager` 固定 pnpm 版本，用 corepack 启用 |
| TypeScript | 6.0 | 7.0（Go 原生编译器）已发布，但 typescript-eslint 8 只支持到 < 6.1，等它跟上再升 |
| Next.js / React | 16.5.1 / 19.2+ | 首页参考的 `next.config.ts` 用了 `cacheComponents`、`partialPrefetching`，属于 Next 16；破坏性变更见 `node_modules/next/dist/docs/app/guides/upgrading/version-16.md`（Turbopack 默认、`next lint` 移除、`middleware` 改名 `proxy`、请求 API 异步） |
| zod | 4.6 | 用自带的 `z.toJSONSchema` 和 `.meta()`（承载 `x-role`），不再需要 zod-to-json-schema |
| Drizzle ORM / drizzle-kit | 0.45 / 0.31 | 生产驱动 postgres.js 3.4 |
| Hono | 4.13 | 5.0 刚发布，等生态（`@hono/node-server`、MCP 适配）跟上再升 |
| Vitest | 4.1 | 5.x 刚发布，暂不升 |
| ESLint / typescript-eslint / Prettier | 9.39 / 8.75 / 3.10 | flat config；Next 16 不再提供 `next lint`，统一用 ESLint CLI |
| MSW | 2.15 | 3.0 刚发布，暂不升 |
| PGlite | 0.3 | 只用于测试：内存 Postgres + pgvector + citext，迁移测试不需要 Docker |

Tailwind CSS 和 Turbopack CSS loader 使用 4.3。基础组件沿用 Radix Vega，使用 Radix Avatar、Dialog 1.3 和 Slot 1.5。动效使用 Motion 12。assistant-ui、Puck 的版本由 14、20 在引入时补充。

### 事实 ID

- 事实：`f_` + 8 位；积木实例：`b_` + 6 位；同一次 `profile.propose` 中的临时引用：`t_` + 1–16 位。
- 字母表 56 个字符，去掉易混淆的 `0 O o 1 I l`；用 `crypto.getRandomValues` 加拒绝采样生成，前后端都能用。
- 56^8 ≈ 9.7×10^13，主键冲突时重新生成即可。数据库中有 CHECK 约束保证格式。
- 理由：要在模型上下文、推荐理由和画布中频繁出现，短而且不易抄错；不用 UUID 是为了省 token。

### API 路由与错误格式

- REST：`/api/...`，**不带版本号**（前后端同仓同发，破坏性变更走 schema CHANGELOG）；MCP：`/mcp/{namespace}`；公开页 `/p/{handle}`、`/e/{code}` 由 Next.js 提供。
- 对话：`POST /api/conversations/{id}/turns` 的响应体就是本轮的 SSE 流；`GET /api/conversations/{id}/stream` 带 `Last-Event-ID` 补发。
- 错误统一为 `{ "error": { "code", "message", "details"?, "request_id"? } }`。`code` 是固定枚举（`validation_failed` 422、`version_conflict` 409、`age_restricted` 451……，见 `packages/schema/src/api.ts`）；`message` 面向用户，用中文。
- 字段命名：事实与 profileData 用 camelCase（前端直接消费）；MCP 工具参数、SSE 数据、HTTP 请求体用 snake_case（与 02、05 中的写法一致）。

### 模拟 API：MSW

- 用 MSW 2，而不是独立的 mock server：同一套 handlers 既能在浏览器里拦截（前端开发），也能在 Node / Vitest 里拦截（后端和集成测试）；SSE 用 `ReadableStream` 回放。
- handlers 背后是内存中的 `DraftStore`，`profile.propose` 的工具桩也用它，所以 Skill 评测（22）、前端（14、23）和 SSE 回放看到的是同一份草稿。
- `EventRead.context` 的桩固定返回一场示例黑客松，30 完成前画像相关任务都靠它运行。

## D10 本地对象存储使用 SeaweedFS（2026-12-11，任务 00）

- MinIO 的默认社区镜像已无法从测试使用的镜像源拉取。本地 Compose 改用 SeaweedFS 的单节点模式，启动时创建私有桶。
- 应用仍使用 S3 接口，默认从宿主机访问 `http://localhost:9000`，使用路径式寻址与 S3 凭据。

## D11 DeepSeek 官方模型 ID（2026-12-11，任务 10）

- 以 DeepSeek 官方 `/v1/models` 返回值为准。LibreChat 本地联调默认用 `deepseek-flash`，另提供 `deepseek-v4-pro`。开启模型 API 的 `thinking` 参数。

## D12 活动功能简化为“填信息 + 固定模版主页”（2026-12-10，用户确认）

- **原设计**：策划对话 → 策划案和活动档案 → 用积木搭活动主页，图像模型生成主视觉。
- **现在**：主办方直接填表，或者说一句话让 AI 起草；活动主页和 9:16 海报用一套固定模版，只填数据。活动档案按类型自动套默认值。详见 [11](11-event-creation.md)。
- **原因**：产品的重点是推荐和交际，活动功能做到够用即可。对活动功能的硬要求只有三条：画像 AI 和推荐 AI 能读到活动简介和面向人群；有邀请码；有一个好看的主页。固定模版的效果也比让 AI 生成页面稳定。
- **模版风格**：白底配柔和的多色渐变和抽象通用图案，不用风格鲜明的深色。沿用首页参考的紫色，是对 D6 的补充。样稿见 [mockups/event-page.html](mockups/event-page.html)。
- **入口按钮**：“加入并做名片”改为“立即报名”。
- **参考过但不采用**：[influencer-event-ops-skill](https://github.com/hiamberhuang/influencer-event-ops-skill) 面向达人活动的运营管理（排期、预算、邀约、座位），超出需要，仓库也没有开源许可证。
- **影响任务**：30、31、32 缩小范围；23 改入口页；20 不再需要为活动主页提供积木机制。

## D30 活动起草直接调用模型（2026-12-11，任务 30）

- **原设计**：Skill `jiaoji-event-planner` 经 LibreChat 对话，用 `event.get_draft`、`event.propose` 改草稿（11 第 6 节）。
- **现在**：API 提供 `POST /api/events/ai-draft`，一次调用兼容 OpenAI 聊天接口的模型（默认 DeepSeek），返回名称、副标题、关键词、简介、面向人群和类型，填进表单，主办方保存后才写入。
- **原因**：起草是一次性的，不需要多轮对话、历史和工具调用。返回结构里没有时间、地点等字段，模型编不进去。以后要做多轮对话时，再接 Skill 和 `event.*` 工具。
- **影响任务**：31 首版不需要单独开发；`event.*` 工具保持占位。

## D31 办活动也可以在对话里完成（2026-12-11，任务 30/31/32，产品方决定）

- **改了什么**：在 D12 和 D30 的基础上，增加一条入口：主办方可以在 AI 对话里办活动，一边聊一边起草，右栏实时预览，和画像访谈同一种形态。表单入口和一句话起草保留。D12 里“不做策划对话”改为：不做**策划案**和**AI 生图**，对话只用来填活动信息。
- **规矩**：
  - 文案（名称、副标题、关键词、简介、面向人群、类型）由 AI 起草，`origin: ai`。
  - 事实（时间、地点、主办方名称、名额、费用、亮点、安排、须知、报名方式）只照主办方说的写：写入必须带原话 `quote`，服务端对照对话里**主办方自己的消息**核对，对不上就拒绝。主办方在选项卡上点中的选项会作为他的消息回到对话，也算他说的。AI 自己说过的话不算。
  - 联系方式（原文和占位符）不能写进活动页面。
  - 发布、邀请码、成员管理依旧没有 AI 工具，只能由人在界面上点。
- **做了什么**：`event.get_draft`、`event.propose` 转为 stable（见 schema CHANGELOG）；对话行带 `event_id` 指向正在写的草稿，第一次读取时自动新建；Skill 为 `jiaoji-event-planner`；右栏预览组件 `EventCanvas`，手机上用整屏弹窗 `EventCanvasSheet`。
- **没做**：`event.apply_template`、`event.generate_cover`、`event.propose_page` 仍是占位。模版只有一套固定版式，不让 AI 选版式或配色。
- **验证情况**：已在真实 LibreChat + DeepSeek 的实验台上跑过（见任务 31 的 STATUS）：事实字段没有出现编造；暴露的问题是 AI 把面向人群写进公开简介、重复追问，已用 Skill 和工具护栏修正。修正后每案例跑了 3 次，12 次里 11 次全部检查通过，唯一一次失败也是面向人群写进了简介（之后工具层又加了拦截）。画像的选项卡、确认卡（`ui.ask_choice` 的扩展、`ui.confirm_facts`、`ui.show_preview`）由任务 22 在试验台上定型，办活动用同一套，前端只做一次。
- **影响任务**：30（工具）、31（Skill）、32（预览组件）、14（三栏页面接入）、10（对话按 `module` 选 Agent）。

## D40 推荐首版的召回与排序（2026-12-11，任务 40）

- 任务 41 首版使用 A 的混合召回，结合全文、向量和「想找 × 能给」。候选保留同好和反向互补配额，按双向关系、当前时段和曝光上限确定性排序。理由从通过可见性和 `match_cite` 判定的事实生成，带事实 ID，在展示前复验。
- 300 份合成画像上三个规则原型公开 Recall@5 都达到 144/144。12 个公开查询的 DeepSeek 抽样中，三种模型方案的理由忠实度均低于 40%。B 的卡片输入量更大，C 的额外放大调用使延迟增加，先保留为实验。指标、计费和样本限制见[任务 40 实验报告](../../research/match/report.md)。
- 仅排名可用的隐藏信号留在双盲路径。首版公开推荐和理由独立于该信号，双盲发布按 09 的分期。

## 尚待用户确认

| 事项 | 现状 |
| --- | --- |
| 产品名称 | 旧项目叫“交集”，首页参考叫“同频 Team Matcher”。设计文档暂用“交集”作为代号 |
| 微信服务号和开放平台资质 | 是否已经具备？只影响微信登录的上线时间，不阻塞开发 |
