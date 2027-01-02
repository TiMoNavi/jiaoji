# 停点 3 · 办完一场活动，带走一份个人说明书

> 这里保留 2026-12-27 首次送审的结果。找人、信息采集、分享和入口布局请看 [2026-12-28 修订记录](revision.md)和[新版截图与录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/README.md)。

2026-12-27　[首次送审截图和录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)　·　[哪里卡住、怎么改、怎样复查](walkthrough.md)　·　[产品验收表](../product/plan.md)　·　[本次决定](../design/10-decisions.md)

先看 **03、04、05**。03 从一份作品做到能转发的长图，04 看一个人为什么值得认识、怎样交换联系，05 看同一场活动换了时段以后，参加者的手机上发生什么。点秒数打开 MP4，点流程名可看对应的截图。所有人物、活动、作品和头像样例均为虚构。

| 流程 | 实际操作 | 手机 390×844 | 电脑 1440×900 |
| --- | --- | ---: | ---: |
| 01　[建活动](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/host/README.md) · 从主题到发布 | 主办方采用草案，开板块，下载并核对二维码 | [69.32 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/01-host-390.mp4) | [70.72 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/01-host-1440.mp4) |
| 02　从海报进活动 | 新朋友扫码注册，报名待审，获准后直接进入活动 | [47.56 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/02-admission-390.mp4) | [44.20 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/02-admission-1440.mp4) |
| 03　[做个人说明书](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/README.md) · 重点 | 林禾交资料、聊三轮、选图、发布、下载，访客打开链接 | [66.00 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/03-manual-390.mp4) | [67.04 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/03-manual-1440.mp4) |
| 04　[找到乔木](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/meeting/README.md) | 先发布再找人，点头像和卡片看完整主页，双方确认后交换联系 | [87.28 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/04-meeting-390.mp4) | [93.40 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/04-meeting-1440.mp4) |
| 05　现场签到和五个阶段 | 主办方切时段和开大屏，参加者扫码、读通知，看主线和入口变化 | [80.44 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/05-onsite-390.mp4) | [79.36 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/05-onsite-1440.mp4) |
| 06　从组队到名次 | 队长接收申请，队员交作品，评委评分，主办方公布结果 | [63.92 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/06-contest-390.mp4) | [64.08 秒](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/video/06-contest-1440.mp4) |

录屏是浏览器操作实录，使用本机样例接口，扫码由程序读取画面中的码。建场、访谈和找人的模型回答来自事先获准并实际调用的 DeepSeek Flash，录制时按原答复重放。录屏不能用来估计模型速度。实际网关、数据库和浏览器入场的测试另见下文。

## 先看产品方在 #55 提出的三处

| 留言要求 | 现在的行为 | 复核位置 |
| --- | --- | --- |
| 活动主页和个人说明书优先 | 仍用现有五段时段和说明书模板。海报下面是一条主线、三个步骤和一个主按钮。下方是我的画像、帮我找人和已开板块。窄屏往下看，电脑右侧同时看通知与环节 | 先交的[手机图](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/mobile/README.md)和[电脑图](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/desktop/README.md)。对照[访客页面](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/manual-visitor-1-390.png)与[下载长图原件](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/manual-export-390.png) |
| 没开的入口不给参加者看 | 关掉时不留空位。已开但还没到时间的写明开放时间，不能提前操作。主办方仍能配置 | [参加者](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/attend/README.md) · [主办方](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/desk/README.md) · [八类入口规则](../product/mechanisms.md#slots) |
| 休闲局破冰直接玩 | “玩破冰问答”可以两人轮流答、看追问、换题，不保存双方的回答。签到留在小步骤和入口。已签、未签、签到关闭都可以玩 | [问答与签到前后](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/attend/README.md) · [休闲局走查](walkthrough.md) |

[四项原答复](https://github.com/TiMoNavi/jiaoji/pull/55#issuecomment-8114203300)均按 A 执行。重发主页再次选择公开范围。关闭被推荐仍可主动找人。新活动按上海时区起步，现场三段先均分，可手调。黑客松开放话题在组队、开发、路演三段各优先看协作意愿、排障经历和作品署名。本人的具体要求优先。注册和入场没有年龄判断。

## 把验收表对到页面

下面按人实际会做的事归组。验收编号仍沿用[停点 1 的表](../product/plan.md)。图册每组标了身份和页面地址。没有界面的后台条件，配合[服务检查](../phase-2/capabilities.md)和本轮复跑核对。各条的系统边界见文末。

| 要做的事 | 验收编号 | 操作和边界 |
| --- | --- | --- |
| 把活动发出去 | B01、B07–B09 | [建场](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/host/README.md)从主题、草稿、开板块到本人发布，下载海报，核对邀请码与二维码。切换模板，改时段，结束后[复用配置](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/settings/README.md)，不复制成员和成绩 |
| 在邀请里进场 | U01、B02–B06 | [登录](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/entry/README.md)后按原邀请进入。名单直通、补答、错码、待审、拒绝、移出和重报分开处理。核对[本人进度](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/apply/README.md)、[分工和名单](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/roster/README.md)与[名单可见范围](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/guests/README.md) |
| 找准这一步 | U02.1–U02.6、B09–B10、B17–B18 | [现场页](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/attend/README.md)查看阶段、剩余时间、三个小步骤、本人完成状态和下一环节。没有画像仍能签到、看日程和使用本场已开的功能。点[消息](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/notices/README.md)回到被调场的报告或申请的原队伍 |
| 交资料、聊几轮、选照片 | U03–U06、B19、R01 | [访谈](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/README.md)先放资料再快填，核对来源、修改、移除，分步预览和选照片。另测[替换与重发](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/handwritten/README.md)及[完全手填](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/short/README.md)。只保存第一步不开放推荐 |
| 确认发布，带到下一场 | U07、B20–B21 | [发布范围](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/share/README.md)区分草稿、本人、本场和访客。补充后再由本人发布。画像可以跨场沿用，本场需要独立保存。普通活动默认本场可见，论坛默认只用于推荐，均可一键更改 |
| 看完整主页、导出和分享 | U08–U10、R02–R04 | [丰富版](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/README.md)和[只写兴趣的周禾](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/short/README.md)沿用同一模板。长名换行，无图用现有默认头像，短内容去掉空栏目。重新读取同一公开发布版后再下载。匿名首次访问有名字、简介和预览图，撤回后旧链接只显示通用提示 |
| 决定想认识谁 | U11–U12、B22–B25、B28、R05–R06 | [发现、对话、队伍](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/meeting/README.md)三处先核对发布资格，发布后回原活动。点卡片或头像进入按读者裁剪的完整主页。只写兴趣可找玩伴，不能据此称人会教学。对方需要私密时只写对方能帮我的部分。另看[20 对互补样例](../product/pairs.md)和[活动问答](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/ask/README.md) |
| 双方同意才交换 | B26–B27、B29–B30 | 申请须本人确认。模拟发送前核对服务中断，旧人物收起，重新核对后原留言还在，等本人再确认。对方撤回后不再送出。点[发现第 14–16 组](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/find/README.md)和[联系、忽略、反馈](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/mail/README.md)。已结束的活动不能新发介绍 |
| 从签到到颁奖 | B10–B14 | [签到大屏与现场管理](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/desk/README.md)，[组队、作品、评分、结果、打卡与抽奖](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/onsite/README.md)。截止、缺资格和不能给自己评分各有检查。多厅签到同一人算一人、多次到场 |
| 在场内互动 | B15–B18 | [广场与相册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/plaza/README.md)可以从相册回原帖点赞。帖子、队伍、项目共用[举报和处置](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/moderate/README.md)，点通知回原对象 |
| 会后复查、导出和清理 | B29–B32 | [多厅汇总、讲者资料与撤回](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/conference/README.md)，[匿名评价、截止与复用](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/settings/README.md)。保留匿名汇总和仍独立获准的联系。满 30 天拒绝明细、清理和重启用本机数据库验证 |
| 账号、公开站与正式入口 | R07 | [注册账号、换头像和退出](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/account/README.md)与[官网](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/site/README.md)。正式构建逐一复核预览页、数据和媒体路径 |

## 哪些是本机实际跑过的

### 直接看得到的交付

- [评审分支](https://github.com/TiMoNavi/jiaoji/tree/codex/review-phase-3/review/phase-3)单独存放媒体，不合入产品。提交 `83a7ff0` 有 26 份 Markdown，471 张手机截图、438 张电脑截图、12 张实际下载文件，共 921 张 PNG。手机有单独的菜单、横向滑动和长页续屏。电脑一屏能容下更多内容。图册会标出哪一端无需这一步。核对 2765 个引用，未发现断链或无入口的文件。
- 用 `ffprobe` 逐段读取 12 份 MP4。H.264、25 帧、无声，时长 44.20 至 93.40 秒。下载长图宽 1080 像素。林禾 4536 高，江舟 2022 高，周禾 1740 高。三人同一版在电脑和手机下的文件分别逐字节相同。另有长短样张 5943、2382 高，活动海报 1920 高。
- 在 Chrome 里操作[20 页](../../apps/app/test/pages/README.md)，两种宽度各一次，另查入口分流、错误、权限与空状态、邀请回跳、名单认领、访谈、问答、授权、对账等。`node docs/product/check-home.mjs` 对照的是设计线框，两宽各验 30 段主线、110 个开启入口和 130 个隐藏入口。真实页面看图册与[阶段 3 脚本](../../apps/app/test/pages/phase3/README.md)。
- `keyboard.mjs` 在 320、375、390、600、768、1024 和 1440 宽共通过 14 组，检查键盘、弹窗焦点、正文裁切和减少动态效果。主按钮、一个小步骤、简介文字在实色背景上的对比度分别为 6.12、6.85、6.92，抽查正文至少 16 像素。官网另查导航、翻页、方向键切换、关闭自动播放与恢复。
- 江舟、周禾用[本机 API](../../apps/api/test/local-server.ts)和测试登录发布，实际写入本机内存数据库，匿名窗口读回，两条路径都没有调用模型。账号另测注册、保存昵称和地址、上传并移除头像，退出后读账号返回 401。地址占用、临时不可用、首次退出失败由测试注入。

### 模型实测与费用

[经产品方同意](../progress.md)，本轮只发送虚构文本。建场 1 次、三轮访谈含工具往返 10 次、推荐和回答复核 10 次，共 21 次 DeepSeek Flash 返回。模型遇到工具参数错误后根据返回继续完成。推荐验证程序最初漏传查询条件，修好后用同一批回答重放，核对人物、依据、详情和错误编号的处理。没有为录第二种宽度重复付费。

按记录用量，143423 个输入和 4108 个输出以[当时的高峰价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)每百万 2 元和 8 元保守估算，本轮约 0.319710 元。加上阶段 2 的 0.398662 元，累计估算约 0.718372 元。阶段 3 上限 8 元，总上限 20 元。未查询实际账单。原始调用记录保留在仓库外，未提交。

### 独立服务

用独立测试目录、PostgreSQL 17、Redis、真实网关和业务进程执行[端到端检查](../../scripts/e2e/README.md)。外部登录由本机模拟。四轮均报告“联调通过”，未删除原有库和卷。

| 新测试环境 | 共用数据库 | 各服务独立数据库 | 重点 |
| --- | --- | --- | --- |
| 空库，`E2E_INVITATIONS=1 pnpm e2e` | 45 步和 4 组浏览器检查，177.687 秒 | 45 步和 4 组浏览器检查，289.156 秒 | 390 和 1440 各走新账号、老账号。待审不读成员页，通过后不填画像进场，错码拒绝。停掉联系服务时主页仍可用 |
| 从旧数据开始，`E2E_ENROLLMENT_UPGRADE=1 E2E_RETENTION=1 pnpm e2e` | 48 步，138.529 秒 | 48 步，219.427 秒 | 虚构旧活动和名单重复升级，提前提醒导出，满 30 天拒绝明细，重启后清理本场明细，保留汇总、独立联系、本人画像和另一场数据 |

`pnpm db:check` 15 组没有待迁移差异。`scripts/e2e/*.test.mjs` 的 59 项、成员主页与阶段 3 的 17 项离线检查通过，`schemas.mjs` 确认 14 份页面样例符合接口格式。

### 整仓和正式构建

- `pnpm check` 完整通过，75 个任务全部成功。格式、架构、规范、类型和测试均通过。37 个有测试计数的工作区共 3590 项通过、13 项按条件跳过。跳过来自[服务装配](../../apps/api/test/service-wiring.test.ts)的条件用例，按服务是否有网关入口、内部接口、AI 工具或自己的表执行。
- 分别运行 `pnpm --filter @jiaoji/site build`、`pnpm --filter @jiaoji/web build`、`pnpm --filter @jiaoji/devtools build`。[路由检查](../../apps/app/test/pages/routes.mjs)确认应用 15 页、公开站 5 页、预览 0 页，评审索引覆盖这 20 个页面地址。[正式预览隔离](../../apps/app/test/pages/production.mjs)对每个构建用三种身份查十个预览或媒体地址，分别请求 HTML 与数据响应。每个构建 60 次，三组共 180 次均为 404。已知正常的登录或条款入口仍可用。
- [分享页检查](../../apps/site/test/share-pages.mjs)在开发双站和正式版进程内各跑两宽。正式版使用 `NODE_ENV=production node apps/site/test/share-pages.mjs --in-memory`，不监听对外端口。丰富、长名、精简、无照片四种都核对首个响应、预览图、匿名阅读、图片授权、版本更新和关闭后重读。没有部署公开服务。
- 屏幕对照首次使用了不同的 `SITE_ORIGIN`，两端邀请海报的二维码出现差异。原图和复测图都解出 `/e/MAP234`，一个指向录屏示例域名，一个指向测试回环地址。保留原图和差异记录后，按[同一地址复测](../../apps/app/test/pages/README.md)。40 张全部通过，31 张逐字节相同，另 9 张单通道最大差 1，两张邀请图完全相同。登录转交页单独记录禁用脚本的首屏，另查正常登录去向。其余 19 页的 38 份结构记录中文字、可见控件、位置和状态完全相同。
- 跨场访谈首次复测在“登录后继续”超时。原样例只对第一次身份读取返回未登录，换成直到模拟登录完成都保持访客。刷新后仍不读旧资料和会话，完成登录才回同一场、同一段访谈。双端复测通过。

## 没有做到或不能据此确认的部分

| 哪一步 | 目前的边界和原因 |
| --- | --- |
| 真实活动和真实用户 | 两轮走查由开发者扮演五种主办方和首次参加者。未组织真实活动、发通知或联系真人。第一次能否独立办完、参与者是否愿意分享、能否聊上并觉得有帮助，要到实际使用中确认 |
| 一分钟快填 | 林禾样例从输入供给到保存，手机脚本 2.62 秒、电脑脚本 2.80 秒，包含自动输入和截屏等待。没有测真人构思时间。访谈、选图与发布另计 |
| 微信与实体设备 | 本轮用 Windows 上的 Chrome 模拟视口，没有实体手机、Safari 或微信内置浏览器。验证了普通网页、下载文件、首个响应中的预览信息和旧链接。未验证系统分享面板、微信抓图或微信缓存。撤回不能收回别人已保存的文件 |
| 外部平台和素材处理 | 没有连接生产登录、真实对象存储、生产文件解析与图片审核服务。用虚构文件和本机样例覆盖上传、失败、重试、拒绝和授权，未审核通过的图片不能展示。没有拿真人照片和履历做端到端验证 |
| 模型、存储与对话 | 真实模型只覆盖获批的建场、访谈和找人。未走 LibreChat 全链路，未用真人资料跑基准。图册里的静态说明、表单示例和普通问答样例不能用于评估模型质量。|
| 注销账号 | 账号页支持退出，尚无自助注销按钮。本轮按 B32 复查[后端受理](../../services/identity/src/auth/account.ts)和[本机清理测试](../../apps/api/test/erasure.test.ts)。外部身份和聊天系统的副本清理尚未验证，不能承诺已彻底删除 |
| 上线与稳定性 | 这六条录像不全程连接真实数据库。独立网关联调覆盖本轮列出的路径。阶段 3 相对阶段 2 没有改编排、迁移或密钥，未重跑整套容器冷启动，[上轮记录在这里](../phase-2/verification.md)。没有上线或修改 GitHub 计费。全流程连接真实库、独立多轮审查、全权限矩阵、逐服务故障、备份恢复和 300 人及 10 倍压力属于阶段 4，尚未开始 |
| 可访问性 | 键盘、字号、对比度和动态效果按脚本覆盖和抽查。没有读屏软件、实体辅助设备或全站认证结果 |

## 本轮采用的默认做法

- 只想先交一份短介绍的人可手填，一条兴趣也可以发布。只填资料仍是草稿。手机长图按公开版排，默认不附活动、联系方式和本场需要。
- 破冰题在同一台设备上轮流看，答案不上报。报名未通过可按现行要求补正。移出后可以只解禁让对方重报，或重新核实后直接放回，原职责不自动恢复。
- 同名补签用本次核对号辅助区分，不能用它代替签到码。多厅统计同时呈现人次和人数。讲者的资料按报告单独授权。交换与介绍由本人确认，授权不明先收起资料。
- 其余细节见 [D96–D108](../design/10-decisions.md)。不需要重答上轮四题。产品方若接受本次范围，可在合并请求回复“停点 3 通过”。若需要修改，请指出具体流程和画面。阶段 4 等明确通过后再开始。
