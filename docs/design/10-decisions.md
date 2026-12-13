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

## D40 推荐首版的召回与排序（2026-12-11，任务 40）

- 任务 41 首版使用 A 的混合召回，结合全文、向量和「想找 × 能给」。候选保留同好和反向互补配额，按双向关系、当前时段和曝光上限确定性排序。理由从通过可见性和 `match_cite` 判定的事实生成，带事实 ID，在展示前复验。
- 300 份合成画像上三个规则原型公开 Recall@5 都达到 144/144。12 个公开查询的 DeepSeek 抽样中，三种模型方案的理由忠实度均低于 40%。B 的卡片输入量更大，C 的额外放大调用使延迟增加，先保留为实验。指标、计费和样本限制见[任务 40 实验报告](../../research/match/report.md)。
- 仅排名可用的隐藏信号留在双盲路径。首版公开推荐和理由独立于该信号，双盲发布按 09 的分期。

## D22 画像不写“本场想找”，改为“这次来”（2026-12-11，任务 22，产品方决定）

- **改了什么**：画像页面去掉 `seeking`（本场想找），换成只讲本人的“这次来”：一两句他为什么来这一场、关心什么、想弄明白或体验什么，外加最多 3 个他愿意聊的话题。按活动区分（`scope: event`）。这条改动替代 [06](06-blocks-and-templates.md) 积木表中的 `seeking`，以及 [02](02-skill-and-flow.md) 的 P4“本场想找”。
- **为什么**：同一场活动的不同时段，一个人想找的人并不一样（组队时、开发卡住时、路演前各不相同），写死在画像上会误导别人，也会误导推荐。画像只负责展示本人。“此刻想找谁”由找人模块接住：本来就有的 `match.set_intent(text, layer, ttl)` 分长期、本场、此刻三层，各有有效期，可以随时说、随时改，也更适合走双盲。
- **写法**：写自己，不写别人；写带着什么兴趣来，不写来的缘由（“导师让我来的”只留在对话里）；分量照本人的来，不拔高。已写进 `jiaoji-profile-builder` Skill。
- **影响**：
  - `packages/schema`：`seeking` 积木换成新积木（实验台暂名 `purpose`，字段 `statement`、`topics`），`x-role` 由 `seek` 改为话题类角色；`flow.ts` 的 P4 和镜头清单跟着改。
  - 推荐：匹配卡、花名册里的“想找”，以及 D40 的“想找 × 能给”召回，改从 `set_intent` 取，不再读画像事实。
  - 六个标杆画像的样例要重写这一块。
- **待定**：黑客松的 `team`（组队状态）同样随时段变化，是否一并挪到找人模块，待产品方确认。
- 试跑记录见 [任务 22 的 ui-tools-draft](../../tasks/22-profile-skill/ui-tools-draft.md)。

## D23 联系方式对画像访谈可见，推荐不可读（2026-12-11，产品方决定）

- **改了什么**：原先的规则是“联系方式永远不进模型”。现在改为：画像访谈里模型可以看到联系方式，以便帮本人填写；推荐链路（匹配卡、花名册、推荐理由、搜索索引）绝不读取联系方式。CLAUDE.md 已同步修改。
- **为什么**：如果访谈里看不到联系方式，后续就没法帮本人填写联系方式面板。真正要防的是推荐时被读到。
- **影响**：
  - 页面内容里不写联系方式，仍由联系方式面板负责（实验台的 `validateValue` 仍然拒绝）。
  - [03](03-platform.md) 第 4 节的“原值不进模型”，以及 [README](README.md) 的“永不进模型”，需要改成“推荐不读取”。这两处还没改，待产品方确认后统一修改。
  - 材料管线的遮蔽（任务 12）是否保留，待定：访谈可以不遮蔽，推荐路径要有明确的隔离。

## D50 页面选用规则写成代码；词块拼图；默认头像（2026-12-12，任务 20，产品方决定风格）

- **改了什么**：
  - 页面“选哪些积木、会不会重复、数字有没有口径”这类能机器判断的规则，从 Skill / 原型文字里搬到代码：`@jiaoji/blocks` 的 `checkComposition` 和积木定义里的 `maxFacts`（见 [06 第 4.2 节](06-blocks-and-templates.md)）。
  - 新增词块拼图的视觉（淡紫无边框方块、8×3 格子、第一个词最大），用于新积木 `strengths`、`traits`，以及带短名的 `ask_me`。风格来自产品方让另一个 AI 做的 `prototypes/`，规则没有照搬。
  - 没有头像时用统一的默认头像（中性像素风小人，戴针织帽、穿连帽衫），关于我里的头像位置不再因缺头像而消失。没有照片的位置用 `prototypes/` 里那组扁平插画占位。
- **为什么**：原型的八条规则是文字，靠模型自觉；其中“重复了怎么办”没有判定办法，“这场想认识”还与 D22 冲突。能判断的交给代码，只有“本人认不认”这种判断才留给界面和本人。
- **影响**：`packages/schema` 的变更见其 CHANGELOG（只增不改）。页面不采用 `seeking` 的词块版式，原因见 D22。原型里还没做的模块（`now`、`education`、`repos`、`awards`、`certificates`、`languages`、`publications`、`talks`、`availability`、`bookshelf`、`places` 等）待产品方排优先级后，按 06 第 6 节的流程逐个新增。
- 编号说明：主分支另有 D47–D49，合并时如有冲突请顺延编号。

## 尚待用户确认

| 事项 | 现状 |
| --- | --- |
| 产品名称 | 旧项目叫“交集”，首页参考叫“同频 Team Matcher”。设计文档暂用“交集”作为代号 |
| 微信服务号和开放平台资质 | 是否已经具备？只影响微信登录的上线时间，不阻塞开发 |
| 黑客松的组队状态（`team`） | 和“本场想找”一样随时段变化，是否也从画像挪到找人模块（见 D22） |

## D51 个人说明书页面就是 Amber 模板和原型本身，规则做成可配置（2026-12-12，任务 20，产品方决定）

- **决定**：`manual`（个人说明书）模板的渲染不再自己设计，而是把 `references/profile-template/` 的模板（CSS、DOM、脚本逻辑）和 `prototypes/` 里加的模块（首页网格、词块、一句话、一些数字、联系我的 1/2/4 个二维码版式）**原样移植**到 `packages/blocks/src/amber/`。D50 里自己重画的那套（860 单位、自绘词块）作废；`card` 模板仍用旧渲染。
- **怎么移植**：`packages/blocks/scripts/build-amber-assets.py` 从模板和原型文件生成 `amber.css`（全部限定在 `.amber` 下）和图标表，渲染代码 `amber/sections.tsx` 沿用模板的 class 和 id。**与原型不同的地方只有**：样式限定前缀；词块去掉 `mosaic` 类名（模板里 Gallup 的 `.mosaic:last-child{transform:scaleX(-1)}` 会把词块文字左右翻转，原型里就有这个缺陷）；词块 3 个时加了一种拼法；1440 宽画布的缩放由 JS 改成纯 CSS（服务端渲染即正确）；补回浏览器默认样式（应用有 Tailwind 预设）；嵌入模式（积木总览、画布）。
- **加的东西**：本人视图里栏目标题旁的“草稿 · N 条未确认”；“能给”每条的“依据”；没有头像时的默认头像（见下）。
- **规则可配置**：选哪个模块、放什么，全部在 `AmberOptions`（栏目顺序、词块个数、默认标题、快捷入口、默认头像地址）；页面检查在 `CompositionConfig`（每条规则开关和严重程度、阈值、可重复的积木、查重的相似度）。按活动类型、镜头换一套，不用改代码。
- **默认头像**：产品方提供两张图——挥手“Hi!”的插画放进“联系我”模块（本人没在版式里指定插画时用它，不拿本人照片顶替）；抱臂的中性头像作为默认用户头像，正方形 1:1、圆形、长方形 3:4 三种尺寸。图片已放进 `apps/web/public/avatars/`（`default-square.png`、`default-circle.png`、`default-rect.png`、`contact-hi.png`），图下垫着 D50 的像素小人，图没放好或加载失败时露出来。
- **对 D50 的修改**：D50 的像素小人降为兜底；词块拼图改为原型的 8×3 方块拼法（本来就是同一套，只是不再自己实现）。
