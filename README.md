# 交集

交集是给 100–300 人线下活动的主办方和参加者用的软件。活动是主线，AI 用户画像和 AI 推荐是两个特色模块。

- **办活动**。从建场、邀请、报名和名单，到日程、签到、组队、项目看板、比赛、打卡、抽奖、广场和复盘。取得资格后先入场，需审批时等通过。
- **我的画像**。活动里最主要的板块。可先交资料，再快填、聊几轮、交照片，或全程手填。发布时选择卡片里的经历短句，说明书保留原文。下一场能直接沿用。本人选择公开后，可分享链接和同版的 1080 像素宽长图。
- **活动助手和推荐**。本场开了活动问答，没发布画像也能问日程。发布后，在同时开放问答和找人的活动里，可以在同一段对话里问日程、找人、看能力图，点开核对原话。全场图还需本场名单查看权。也能从“找人”刷卡，按阶段找队友、找人帮忙或认识作品作者。点卡片看同场说明书，私密需要不写进理由。

## 停点 5 · 四页选样和上线前演练

从邀请或海报直接打开活动。未入队的参加者可以扫码看获准查看的本场作品，再决定要不要申请加入。这次仅在本机评审浏览器中试用新配色与助手，线上没有换版。

[看四页和三个助手](https://github.com/TiMoNavi/jiaoji/blob/52974ea42d5250ec883e0f5b038bdbf7a0a1ba57/README.md) · [八条线实走结果](docs/launch/README.md) · [AI 原话和用时](docs/launch/ai-issues.md) · [本轮批复](docs/reviews/stop-v.md) · [网页走查](scripts/launch/README.md) · [本机演练结果](docs/launch/rehearsal.md) · [换版与恢复](docs/launch/operations.md) · [费用和真机待办](docs/launch/preparation.md)

## 停点 V · 2027-01-02 页面美化（上一版）

[手机和电脑改前改后](https://github.com/TiMoNavi/jiaoji/blob/5a3f3d5bf2d3b1f28c48a2437b7db9a7b40b7165/README.md) · [手机录屏](https://github.com/TiMoNavi/jiaoji/blob/5a3f3d5bf2d3b1f28c48a2437b7db9a7b40b7165/review/visual/arrival.mp4) · [六种海报与首屏大小](docs/visual/README.md) · [五段真实对话](docs/visual/assistant.md)

现在从活动列表、邀请、报名走到活动主页，都能认出同一场活动。比赛、论坛、讲座、课程、休闲局和其他活动各有自己的小岛。电脑把当前步骤和主要操作并排放，手机保留下方导航。主办方可以在发布前先看到海报样子。自传背景仍优先，已发布的旧海报不自动换图。

首次介绍可以跳过。活动助手等候时会告诉你它在做什么。个人说明书、分享长图、参加资格和找人权限沿用原规则。产品方已通过停点 3B，取消原阶段 4。产品方要求 V 继续修订，见[后续批复](docs/reviews/stop-v.md)与[进度](docs/progress.md)。

## 停点 3B · 2027-01-01 修订（已通过）

[从录屏开始](https://github.com/TiMoNavi/jiaoji/blob/4080c29787140977a6158e3d7e863c2e2ef2cbef/review/phase-3b/revision/publish-casual-390.mp4) · [完整图册](https://github.com/TiMoNavi/jiaoji/blob/4080c29787140977a6158e3d7e863c2e2ef2cbef/review/phase-3b/revision/README.md) · [本次评审](docs/phase-3b/revision.md) · [检查和用量](docs/phase-3b/revision-checks.md) · [分工表](docs/phase-3b/revision-team.md)

主办方点“办一场活动”，先选类型和谁能来，再填名称、时间、地点，最后预览并发布。时间、地点可以选“还没定”。发布后直接保存海报、复制链接和微信群消息。没有配好的可选板块可以后补。

管理分首页、报名的人、现场、设置。首页按进度突出审核、发邀请、签到、下一步或回顾。电脑可多选审核，手机可以逐人处理。满员可排候补，审核和移出有 5 秒撤销。改期、改地点、递补和取消会发站内通知。

在“现场”排步骤、加板块、调整参加者入口。组队、交作品和比赛可分开用。参赛方式可选个人、组队或都行。主办方可以在设置里逐项决定助手能读什么。

活动、团队、项目共用起草和海报流程。本人核对后再提交，海报上的署名另行同意。能聊天或调用工具的 AI 都经 LibreChat。实际测试中使用模拟响应的场景和上线前待补项见[验证边界](docs/phase-3b/ai.md)。

新增板块、小组件、活动类型、海报或起草，先读[开发手册](docs/extending/README.md)。说明和专属代码放进新目录，运行 `pnpm extensions:check` 核对生成结果与授权范围。

## 停点 3 · 2026-12-29 第四轮修订

[两段手机录屏与双端图册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/README.md) · [第 8 节逐项核对](docs/phase-3/revision-4.md) · [八对人的申请原文](docs/phase-3/revision-4-drafts.md) · [十二问和模型费用](docs/phase-3/revision-4-assistant.md) · [产品方批复](docs/reviews/stop-3-round-4.md)

先看周禾打开乔木的个人主页。点“联系我”里的小锁就能看到下一步。同场可以申请认识。乔木同意后，原处能放大二维码、复制文字。底部“看联系方式”直接跳回该栏。在活动里打开完整画像也一样。本人可以按项改可见范围，以前存的图仍只给自己看。

申请窗先列想聊的事。如果你填过“这场想找”且有人对得上，会自动写一份草稿。否则先选话题或自己写。看活动助手的录像，可以跟着林禾找做过木工的人，再看对方、双方和全场三张图。点图上的内容能查到依据。

### 2026-12-29 第三轮修订记录

[两段手机录屏、三种图表与说明书对照](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/README.md) · [第 9 节逐项核对](docs/phase-3/revision-3.md) · [五对申请与经历短句](docs/phase-3/revision-3-drafts.md) · [45 组说法](docs/phase-3/revision-3-roster.md) · [助手实测和费用](docs/phase-3/revision-3-assistant.md) · [产品方批复](docs/reviews/stop-3-round-3.md)

在活动里点“活动助手”，先问路演时间，再说“想认识做投资的人”。即使原文只写了“天使投资人”，也会交给助手判断。刷卡本身不调模型。点云朵问眼前的人，长按可以转到星球，看到主办方允许你查看的本场名单。

右滑或点“想认识”会弹出申请窗。可以改写草稿、换说法，也能手写。关窗不发，点“发送申请”才送达。对方在消息或刷卡里看理由，点一次同意就成为好友。双方只看到对方愿意给好友看的联系渠道。

### 2026-12-28 第二轮修订

[星球过渡、刷卡和整屏报名](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-2/README.md) · [第二轮核对](docs/phase-3/revision-2.md) · [三对人的九个云朵回答](docs/phase-3/round-2-cloud.md)。当时的图片只作历史对照。手机说明书和好友申请按第三轮批复更新。

### 2026-12-28 第一轮修订

[第一轮录屏和双端截图](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/README.md) · [第 8 节逐项核对](docs/phase-3/revision.md) · [产品方批复](docs/reviews/stop-3.md) · [合并请求 #56](https://github.com/TiMoNavi/jiaoji/pull/56)

这轮记录了找人入口、云朵问答和分步填资料。申请倒计时和双向确认已按第三轮批复取消。

注册收称呼和本人的联系方式。报名答过的身份、技能在做画像时让本人核对。第二场可沿用。发布前能切换简卡、卡片、完整画像、分享版。分享长图先看成品，可分别去掉联系方式和主页二维码。公开网页和图片都不放本场需要。

### 2026-12-27 首次送审

**[评审图册和十二段录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)。** 从[手机上的活动主页](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/mobile/README.md)开始，再看[林禾的完整说明书](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/README.md)、[实际下载的长图](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/manual-export-390.png)和[一条兴趣做出的主页](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/short/README.md)。评审分支单独保留，不合入主分支。

[六个身份的两轮走查](docs/phase-3/walkthrough.md)记录了哪里卡住、怎样改。[首次送审记录](docs/phase-3/verification.md)列出验证方法和未完成的部分。图中人物、活动和作品都是虚构的。录制时重放了对这些样例实际调用 DeepSeek 得到的答复，页面大多使用本机模拟接口。当前状态以[进度](docs/progress.md)为准。

| 想了解 | 从哪里看 |
| --- | --- |
| 主办方和第一次来的参加者分别怎么用 | [建场到发布](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/host/README.md) · [扫码报名](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/entry/README.md) · [找人和加好友](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/README.md) |
| 停点 2 做过哪些检查，哪些还没验证 | [四种数据库组合、两种屏宽、容器和 DeepSeek 实测](docs/phase-2/verification.md) |
| 重构动了哪里，如何复核 | [改动、风险、前后数字和删除清单](docs/phase-2/refactor.md) · [20 页双尺寸检查](apps/app/test/pages/README.md) |
| 参加活动、发布画像、找人和复盘 | [逐项能力与样例](docs/phase-2/capabilities.md) · [单库、分库、升级和到期联调](scripts/e2e/README.md) |
| 服务怎样配合 | [入口、数据归属和依赖](docs/design/19-as-built.md) · [接手说明](docs/handoff.md) |
| 目标界面怎样操作 | [打开线框](docs/product/README.md#怎样试走) · [20 对互补样例](docs/product/pairs.md) |

报名获准后直接进活动。未发布画像时，只锁推荐。参加者只看主办方已开启的入口，还没到时间的会写明开放时间。休闲局的破冰主按钮直接打开双人问答，签到另有入口。

## 体验设计样例

[第二轮批复](docs/reviews/stop-1.md) · [打开线框](docs/product/README.md#怎样试走) · [逐段主线](docs/product/scenarios.md#phase-walk) · [八格状态](docs/product/mechanisms.md#slots) · [七项缺口](docs/product/plan.md#review-gaps) · [20 对互补样例](docs/product/pairs.md) · [确认记录](docs/product/questions.md) · [检查结果](docs/progress.md)

在本地用浏览器打开 `docs/product/wireframes/index.html`，选“河岸创作夜”的活动主页。点海报下的五个阶段，核对主线、八格状态、两条通知和当前环节。再换到学院活动、会议、论坛、休闲局或自定义示例。手机从上往下看，电脑能在右边同时看见通知和日程。

点“帮我找人”，用虚构资料确认发布，回到原入口。点推荐卡头像，和本人的主页、访客页、下载长图对照。不想填表可直接看[个人说明书样张](docs/product/wireframes/index.html#manual/owner)。刷新清空本地输入。线框演示虚构活动，未连接数据库或真实模型。

## 接手开工

仓库分四个阶段推进。停点 1、2、3 和 3B 逐次等产品方确认。任务写在 [KICKOFF.md](KICKOFF.md)，规则写在 [AGENTS.md](AGENTS.md)。

1. 克隆仓库，参与开发时使用获准的协作账号。Windows 建议首次用 `git -c core.autocrlf=input clone <仓库地址>` 保留仓库换行，克隆后按 [AGENTS.md](AGENTS.md) 装好防误推钩子。
2. 从 [docs/progress.md](docs/progress.md) 看是否在等确认，按 [AGENTS.md](AGENTS.md) 的顺序阅读。阶段分支用 `codex/phase-N`，阶段 3B 用 `codex/phase-3b`。主分支只由产品方合并。停点没有明确通过时不要开始下一阶段。
3. 按需要准备 Node 24、仓库锁定的 pnpm 和 GitHub CLI。Docker 及系统设置由电脑主人决定。离线检查无需模型。真实测试只用经授权的 DeepSeek 和虚构人物，累计上限 100 元人民币，每轮调用前另经 Codex 确认范围和金额。密钥只放 `infra/.env`。

## 在本机跑起来

```bash
corepack enable
pnpm install
pnpm check
```

`pnpm check` 跑排版、规范、类型和测试，不需要 Docker。要覆盖共用的推荐曝光计数，给 `TEST_REDIS_URL` 指一个专用测试用 Redis。不要指向真实活动数据。

**Windows 上先看这里**（2026-12-27 核对）

- 用 Node 24 和根目录锁定的 pnpm。已有相应版本可跳过 `corepack enable`。没有写入全局目录的权限时，在临时目录生成命令，只把临时目录加到当前终端的 PATH。
- JSON Schema 的测试逐字比对文件。遇到换行差异，先用 `git ls-files --eol packages/schema/generated/profile-data.schema.json` 检查。若是 `i/lf w/crlf`，可在独立目录按上面的克隆方式重试，无需重写生成物或改系统设置。
- 已用原生 Windows 运行 `pnpm db:check` 和 `pnpm e2e`。用专门的空测试库和独立 Redis。动态端口重叠时把 `E2E_PORT_BASE` 设成一段可用端口的起点，本次为 19400。按[说明](scripts/e2e/README.md)分别复验新库、升级和分库。

**只看界面**，不需要 Docker 和密钥。数据在内存里，重启就清空。填个名字就能测试登录。活动起草可用固定示例，默认没有真实 AI 对话。开两个终端：

```bash
pnpm --filter @jiaoji/api dev:local
```

```bash
API_ORIGIN=http://127.0.0.1:4000 pnpm --filter @jiaoji/web dev
```

然后打开 <http://localhost:3000>。前端默认连网关的 4200 端口，所以这里要指定 `API_ORIGIN`。要直接试登录，打开 <http://localhost:3000/api/auth/login?return_to=/events>。测试登录只供本机使用。

在 Windows PowerShell 里也可以像这次验证一样，把两个进程都限定在本机地址。以下两段分别在两个终端运行，浏览器同样使用 <http://127.0.0.1:3000/api/auth/login?return_to=/events>。

```powershell
$env:AUTH_PUBLIC_ORIGIN = 'http://127.0.0.1:3000'
pnpm.cmd --filter @jiaoji/api dev:local
```

```powershell
$env:API_ORIGIN = 'http://127.0.0.1:4000'
pnpm.cmd --filter @jiaoji/web dev
```

**起数据库等基础设施**，需要 Docker：

```bash
sh infra/gen-env.sh
pnpm infra:up
export DATABASE_URL="$(grep '^DATABASE_URL=' infra/.env | cut -d= -f2-)"
pnpm db:migrate
node --env-file=infra/.env --import tsx packages/db/scripts/roles.ts
```

再往后按需要选：

| 想做什么 | 还需要 | 照着做 |
| --- | --- | --- |
| 整套服务跑一遍，不含 AI | 无，登录是假的 | [端到端联调](scripts/e2e/README.md) |
| 真实的 AI 访谈和找人 | DeepSeek 密钥 | [AI 联调](infra/librechat/README.md) |
| 真实登录 | 在 Logto 控制台建应用 | [登录配置](infra/logto/README.md)，然后 `pnpm dev` |
| 只查整套容器能否启动 | 隔离测试配置。先备份 `infra/.env`，结束后恢复。脚本只在测试进程中覆盖模型和登录设置 | [启动检查](scripts/smoke-compose.sh) · [基础环境](infra/README.md) |

## 架构

```mermaid
flowchart TB
  browser[浏览器] --> app[登录应用与公开站]
  app --> entry[4200 统一入口]
  entry --> identity[账号与初步资料]
  entry --> file[文件与材料]
  entry --> event[活动与现场]
  entry --> contact[联系方式]
  entry --> profile[画像]
  entry --> match[找人]
  entry --> chat[对话与助手]
  file -.-> parser[按需解析]
  chat --> LibreChat
  worker[后台任务] -.-> queue[事件与队列]
```

[七个业务进程](docs/design/19-as-built.md)保留原来的十五个模块。活动、报名和名单在一次数据库事务里合作。找人读不到联系方式表和加密密钥。发布、加好友和共享内容仍由人确认。具体见[调用方向和模块边界](docs/design/13-microservices.md)。

| 目录 | 负责什么 |
| --- | --- |
| `apps/` | `app` 是登录应用和浏览器统一入口，包名沿用 `@jiaoji/web`。另有 `site`、`devtools`、`gateway`、`api`、`worker` 和独立的 Python 解析器 `parser` |
| `services/` | 七个业务进程，十五个模块。同组用公开函数，跨组用内部接口和领域事件。表、迁移和测试按模块归属 |
| `packages/` | `features` 各前端功能包，`api-client` 统一请求，`web-kit` 共用页面能力，`schema` 契约、`db` 迁移工具、`policy` 权限、`service-kit` 和 `server` 服务公共件、`blocks` 主页积木及 `ui`、`motion` |
| `skills/` | AI 怎么聊：画像访谈、活动策划、找人 |
| `benchmarks/`、`mocks/` | 评测样例。演示只用虚构资料，避开真人样例 |
| `infra/`、`scripts/`、`tools/` | 容器编排，联调脚本，评测工具 |
| `docs/` | 产品和设计文档 |
| `tasks/`、`research/`、`artifacts/` | 早期任务记录、研究实验和验收截图，作历史参考 |
| `references/` | 只读参考，含不能外传的内容 |

## 文档

| 想知道 | 看 |
| --- | --- |
| 做到哪、还差什么 | [全局与交接](docs/handoff.md) |
| 为什么做这个 | [项目意图](docs/vision.md) |
| 产品往哪走 | [产品规划](docs/design/20-product-plan.md) |
| 已有机制能加什么，怎么试做 | [扩展开发手册](docs/extending/README.md) |
| 怎么加表、接口、AI 工具和服务 | [扩展指南](docs/design/15-extending.md) |
| 已经定了什么、为什么 | [决定记录](docs/design/10-decisions.md) |
| 其余设计文档 | [设计文档目录](docs/design/README.md) |

## 资料与评审范围

仓库可见性与评审许可按 [D97](docs/design/10-decisions.md) 执行。产品方同意保留公开状态并发布这轮虚构样例的截图和录屏。处理资料时仍遵守 [AGENTS.md](AGENTS.md) 的限制。请勿在演示、日志或提交里使用真实报名资料、私人文件、受限素材或密钥。
