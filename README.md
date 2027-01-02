# 交集

交集是给 100–300 人线下活动的主办方和参加者用的软件。活动是主线，AI 用户画像和 AI 推荐是两个特色模块。

- **办活动**。从建场、邀请、报名和名单，到日程、签到、组队、项目看板、比赛、打卡、抽奖、广场和复盘。取得资格后先入场，需审批时等通过。
- **我的画像**。活动里最主要的板块。AI 先请本人交资料，再聊几轮、交照片，主页边聊边成形。本人发布后可用于推荐、个人主页和同设计的分享长图，下一场沿用。
- **帮我找人**。这是 AI 推荐的入口。发布画像后，按当前阶段找队友、找人帮忙或认识作品作者。点头像或卡片看完整的个人说明书。对方的需要为私密时，只说他能帮你什么。

## 停点 1 第二轮修订 · 2026-12-26

[第二轮批复](docs/reviews/stop-1.md) · [打开线框](docs/product/README.md#怎样试走) · [逐段主线](docs/product/scenarios.md#phase-walk) · [八格状态](docs/product/mechanisms.md#slots) · [七项缺口](docs/product/plan.md#review-gaps) · [20 对互补样例](docs/product/pairs.md) · [待确认的两件事](docs/product/questions.md#age) · [检查结果](docs/progress.md)

在本地用浏览器打开 `docs/product/wireframes/index.html`，选“河岸创作夜”的活动主页。点海报下的五个阶段，核对主线、八格状态、两条通知和当前环节。再换到学院活动、会议、论坛、休闲局或自定义示例。手机从上往下看，电脑能在右边同时看见通知和日程。

点“帮我找人”，用虚构资料确认发布，回到原入口。点推荐卡头像，和本人的主页、访客页、下载长图对照。不想填表可直接看[个人说明书样张](docs/product/wireframes/index.html#manual/owner)。刷新清空本地输入。原[合并请求 #54](https://github.com/TiMoNavi/jiaoji/pull/54)等待产品方确认，阶段 2 尚未开始。

以上是目标体验。现有应用仍可能把无画像用户送去访谈，当前导出仍是 1280×720 简卡。修订只改方案和离线线框。真实登录、真实模型、整套容器启动和并发仍待验证。详见[全局与交接](docs/handoff.md)。

## 接手开工

这个仓库由 Codex 连续运行推进，分四个阶段，前三个阶段做完各停一次，等仓库主人确认。任务写在 [KICKOFF.md](KICKOFF.md)，规则写在 [AGENTS.md](AGENTS.md)。

1. 接受仓库主人的 GitHub 协作邀请，把仓库克隆下来。Windows 建议首次用 `git -c core.autocrlf=input clone <私有仓库地址>` 保留仓库换行，克隆后按 [AGENTS.md](AGENTS.md) 装好防误推钩子。
2. 准备 Node 24 和 GitHub CLI。Docker 环境及安装方式由电脑主人决定，阶段 2 结束前须跑通本项目整套容器启动。运行 `gh auth login` 登录自己的账号。Windows 上用 Git Bash 跑下面的命令。
3. 运行 `sh infra/gen-env.sh`，再向仓库主人私下要一把 DeepSeek 密钥，填进 `infra/.env` 的 `DEEPSEEK_API_KEY=`。不要提交，也不要贴进 Codex 对话。即使已经配置，也要等产品方给出花费上限，付费验证前通过 Codex 提问。
4. 让 Codex 能连续跑。它默认不能联网，装依赖和推分支会卡住，按[官方说明](https://developers.openai.com/codex/agent-approvals-security)打开联网（`[sandbox_workspace_write]` 下的 `network_access = true`），并选好需要放行的操作由谁批准。
5. 在仓库根目录启动 Codex，粘贴阶段 1 的目标。它停下后，把它的问题和合并请求发给仓库主人，拿到答复再粘下一条，`【】` 里换成答复原话。

看不到 `/goal` 命令时，先运行 `codex features enable goals`。

阶段 1：重新定义产品和使用场景

```text
/goal 按 KICKOFF.md 完成“开工准备”和“阶段 1”，遵守 AGENTS.md。只写文档和线框图，不改产品代码。完成条件：“停点 1”列出的每一项都做到，成果已推到 codex/phase-1，指向 main 的合并请求已打开，要产品方定的问题已列出。满足后立即停止，不开始阶段 2。
```

阶段 2：重构前后端

```text
/goal 停点 1 已通过，产品方的答复是：【粘贴答复原话】。按 KICKOFF.md 只做“阶段 2”，遵守 AGENTS.md。完成条件：“停点 2”列出的每一项都做到，附上检查命令的真实结果，成果已推到 codex/phase-2，指向 main 的合并请求已打开。满足后立即停止，不开始阶段 3。
```

阶段 3：优化前端和交互体验

```text
/goal 停点 2 已通过，产品方的答复是：【粘贴答复原话】。按 KICKOFF.md 只做“阶段 3”，遵守 AGENTS.md。完成条件：“停点 3”列出的每一项都做到，所有界面的手机和电脑截图、6 条流程的录屏已推到 codex/review-phase-3，代码已推到 codex/phase-3，指向 main 的合并请求已打开。满足后立即停止，不开始阶段 4。
```

阶段 4：完整测试和上线质量

```text
/goal 停点 3 已通过，产品方的答复是：【粘贴答复原话】。按 KICKOFF.md 做“阶段 4”，遵守 AGENTS.md。完成条件：“最终交付”列出的每一项都做到，成果已推到 codex/phase-4，指向 main 的合并请求已打开。不部署，不合并 main。
```

## 在本机跑起来

```bash
corepack enable
pnpm install
pnpm check
```

`pnpm check` 跑排版、规范、类型和测试，不需要 Docker。要覆盖共用的推荐曝光计数，给 `TEST_REDIS_URL` 指一个专用测试用 Redis。不要指向真实活动数据。

**Windows 上先看这里**（2026-12-26 核对）

- 用 Node 24 和根目录锁定的 pnpm。已有相应版本可跳过 `corepack enable`。没有写入全局目录的权限时，在临时目录生成命令，只把临时目录加到当前终端的 PATH。
- JSON Schema 的测试逐字比对文件。遇到换行差异，先用 `git ls-files --eol packages/schema/generated/profile-data.schema.json` 检查。若是 `i/lf w/crlf`，可在独立目录按上面的克隆方式重试，无需重写生成物或改系统设置。
- 原生 Windows 上 `pnpm db:check` 和 `pnpm e2e` 的子命令、服务入口判断和退出方式依赖 Unix 行为。建议在已有的 Linux 环境运行这两项。只把终端换成 Git Bash 仍可能使用 Windows 版 Node。此次通过所用的临时适配和限制见[进度](docs/progress.md)。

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
pnpm.cmd --filter @jiaoji/web dev --hostname 127.0.0.1
```

**起数据库等基础设施**，需要 Docker：

```bash
sh infra/gen-env.sh
pnpm infra:up
export DATABASE_URL="$(grep '^DATABASE_URL=' infra/.env | cut -d= -f2-)"
pnpm db:migrate
```

再往后按需要选：

| 想做什么 | 还需要 | 照着做 |
| --- | --- | --- |
| 整套服务跑一遍，不含 AI | 无，登录是假的 | [端到端联调](scripts/e2e/README.md) |
| 真实的 AI 访谈和找人 | DeepSeek 密钥 | [AI 联调](infra/librechat/README.md) |
| 真实登录 | 在 Logto 控制台建应用 | [登录配置](infra/logto/README.md)，然后 `pnpm dev` |
| 整套容器启动 | 登录和 AI 的配置都填好 | [基础环境](infra/README.md) |

## 架构

```mermaid
flowchart TB
  web["网页 apps/web"] --> gateway["网关 apps/gateway：唯一入口"]
  gateway --> core["core apps/api：页面拼装，不连数据库"]
  gateway --> events["办活动：event signup share roster activity file"]
  gateway --> person["人和资料：identity onboarding profile material contact"]
  gateway --> ai["AI：agent assistant match"]
  ai --> librechat["LibreChat：只在后台跑对话"]
  librechat --> deepseek["DeepSeek 模型"]
  person --> parser["文档解析 apps/parser"]
  events -. 领域事件 .-> worker["后台任务 apps/worker"]
  person -. 领域事件 .-> worker
```

- 有表的服务各管自己的表和数据库账号。页面拼装、分享和推荐当前没有自己的业务表。服务之间只走内部接口和领域事件。
- 推荐永远拿不到联系方式。
- AI 只能提草稿。发布、交换联系方式、发邀请码由人在界面上点。

服务之间谁调用谁、每个服务有哪些表，见[现在的后端](docs/design/19-as-built.md)。

| 目录 | 内容 |
| --- | --- |
| `apps/` | 五个应用：`web` 前端，`gateway` 入口，`api` 页面拼装，`worker` 后台任务，`parser` 文档解析（Python） |
| `services/` | 14 个业务服务，彼此不引用代码 |
| `packages/` | 公共代码：`schema` 数据契约，`db` 迁移，`policy` 权限，`service-kit` 和 `server` 服务公共件，`blocks` 主页积木，`ui` 组件，`motion` 动效 |
| `skills/` | AI 怎么聊：画像访谈、活动策划、找人 |
| `benchmarks/`、`mocks/` | 6 个标杆画像和虚构数据，测试和演示用 |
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
| 怎么加表、接口、AI 工具和服务 | [扩展指南](docs/design/15-extending.md) |
| 已经定了什么、为什么 | [决定记录](docs/design/10-decisions.md) |
| 其余设计文档 | [设计文档目录](docs/design/README.md) |

## 不能公开

仓库必须保持私有：里面有商业模板源码、真人的资料和联系二维码，还有一场真实活动的报名数据。使用规则见 [AGENTS.md](AGENTS.md) 的“私有内容”。
