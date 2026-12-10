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

## 尚待用户确认

| 事项 | 现状 |
| --- | --- |
| 产品名称 | 旧项目叫“交集”，首页参考叫“同频 Team Matcher”。设计文档暂用“交集”作为代号 |
| 微信服务号和开放平台资质 | 是否已经具备？只影响微信登录的上线时间，不阻塞开发 |
