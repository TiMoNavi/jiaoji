# 停点 5 · 网页走查的共用约定

只连本机回环地址和本轮独立数据。用 Playwright 操作真实网页、服务与数据库。登录用现有的本机 OIDC。运行目录在仓库外，勿上传登录信息、原始日志或未审阅的图片。禁止模拟业务请求或响应，禁止直接写表。用网页完成待验证动作，可读取返回值或同角色的只读接口确认结果。手工录入允许的地方不要消耗模型费用。

每条线一个入口，按下表将同一场活动里的操作交错进行。`journeys/01.mjs` 等文件按步骤名导出 `async function publish(c)` 这样的函数，步骤名全局唯一。辅助文件放各自的子目录。每个步骤单独启动也要能接着走，优先从已有的活动链接进入。允许按实际步骤调细。不要依赖另一条线的未提交文件。

| 顺序 | 入口 | 步骤 | 内容 |
| --- | --- | --- | --- |
| 1 | 01 | publish | host 三屏发布审核制“江畔造物黑客松”，开启并配置必要的真实板块、报名题，保存二维码、邀请与活动地址 |
| 2 | 02 | apply | maker 新浏览器扫码进邀请、登录注册、填写题目并申请，等待审核 |
| 3 | 01 | admit | 其他虚构成员在网页报名。主办方拒绝 denied，通过 maker、partner、judge、visitor、later 等，wait 排候补。保留满员 |
| 4 | 08 | admissionErrors | 核对被拒和满员用户的真实提示，另一个人为 full |
| 5 | 01 | announce | 改地点、开签到码、安排日程和阶段，保存签到地址 |
| 6 | 02 | arrive | maker 收到批准和地点变更、进活动、签到、日程。未发布画像 |
| 7 | 08 | accessErrors | maker 未发布点推荐，断网再连 |
| 8 | 03 | compose | maker 真访谈，partner 手填，later 和 visitor 需要时手填。发布并允许他人发现 |
| 9 | 04 | share | partner 陈屿把手写的分工改成同场可见，开放访客链接、复制链接、保存长图。guest 在另一个未登录窗口核对，撤回后旧链接失效，陈屿保留活动内画像和推荐 |
| 10 | 05 | meet | partner 和 maker 通过滑卡和对话看人，双方同意互见。另一个人先放着。关推荐后再次核对 |
| 11 | 06 | project | maker 建队、partner 加入，写“转角路标”作品、图片与海报，visitor 扫码看作品、申请，judge 打分、观众投票。02 的组队与此步共用 |
| 12 | 02 | onsite | 打卡和抽奖，与 host 配合操作 |
| 13 | 01 | results | 公布比赛，切换步骤并结束，核对其他人看到结果 |
| 14 | 02 | feedback | 参加者填反馈 |
| 15 | 01 | closeEvent | 发回顾、导出名单 |
| 16 | 07 | casual | host 建“河岸散步局”，walker 直接报名、破冰、广场照片和回顾，好友 peer 见证 |
| 17 | 08 | trouble | 独立临时事故场次，双击提交、活动取消。AI 无回应单独演练，不能替换回答 |
| 18 | 08 | silence | 在本机暂停本轮对话依赖期间，核对无回应时的反馈和出路 |

## 第一次运行和断点续跑

1. 按[本机演练手册](../../docs/launch/operations.md)启动真实业务、任务进程、身份入口、文件服务和 LibreChat。仅网页业务走查用 [OIDC 本机替身](../e2e/mock-oidc.mjs) 登录，不能用正式身份库。保证演练域名、二维码基址、站点地址相同。准备带 Playwright 的仓库依赖、本机 Chrome 或 Chromium，以及装有 Pillow 和 zxing-cpp 的独立 Python 环境。
2. 在仓库根目录设置下面的环境变量。若本机端口不同，一并改成实际回环地址。每轮专用输出目录应在仓库外，不要共用已有浏览器的登录资料。一个目录同一时间只能有一个网页步骤运行。
3. 先执行第 1 到 7 步。将下例的最后一行换成表中步骤名就可以逐段跑。当前一场已有未完成的录制时，复用原目录，失败在哪一步就核对哪一步。不要删掉已有状态、继续重复提交或重复花钱。新一轮从新数据库、全新的目录开始，避免账号和已有状态串场。

```powershell
$env:LAUNCH_ORIGIN = 'http://127.0.0.1:23546'
$env:LAUNCH_OIDC = 'http://localhost:24000/oidc/auth'
$env:LAUNCH_STORAGE = 'http://127.0.0.1:23545'
$env:LAUNCH_DIR = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'jiaoji-demo\walk-01'
$env:LAUNCH_CHROME = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
$env:LAUNCH_QR_PYTHON = (Get-Command python -CommandType Application | Select-Object -First 1).Source
$env:LAUNCH_WIDTH = '390'
node scripts/launch/run.mjs publish
```

各角色在网页上登录。多步可以分开排队，同一活动的阶段只往前走，结束后不能回到比赛中。

导出要在浏览器的下载记录里拿到两份 CSV。若页面报导出不可用，先比对网页和服务响应。本机曾出现下载管理器接管请求，服务返回 200 而浏览器收到空的 204。给 `LAUNCH_CHROME` 指定独立的 Playwright 浏览器后，从原目录续跑 `closeEvent` 核对两份文件。已发布的回顾不再重发。

- 第 8 步可拆成 `writePeers`（三位同伴手填）、`interview`（林禾交资料、对话、中断与继续）、`portrait`（选图）、`publishMaker`（确认发布）。先手填同伴也可以。
- 页面里的“稍后继续”留在同一浏览器完成。若前两轮都有完整回执，第三轮尚未开始，执行窗口却意外关闭，先核对已保存的图片、对话和费用。浏览器的对话记录已丢失时，主代理可按原授权在剩余额度内单独执行一次 `reopenInterview`。它核对原来选中的资料，开一段新访谈，前两轮另存带 `-retry` 的记录。不会覆盖初次答复，也不算作原对话恢复。未获授权或回执不明时不要重发。
- 第 9 步在 `writePeers` 完成后就能执行 `node scripts/launch/run.mjs share`，不用等林禾访谈或再次手填。也可顺序执行 `exportProfile`（陈屿调整分工权限、核对两版、允许访客访问、复制链接并下载长图）、`checkGuest`（访客可见介绍，看不到分工和邮箱）、`withdrawShare`（本人关闭访客访问，复核旧链接的画像请求返回 404 和场内推荐授权）。中断后在原目录续跑 `share`。
- 第 10 步顺序是 `swipe`、`askPeople`、`applyFriend`、`becomeFriends`、`applyLater`、`leavePending`、`stopDiscovery`。第 11 和 12 步只需前面已入场，可以穿插。做第 13 步前完成本场所有互动和选样。第 16 和 17 步使用独立活动。
- 如果 `askPeople` 按需要找人没有给出滑卡见过的林禾，先保存这次原话和结果。仍在获准的范围和费用内时，主代理可另外执行一次 `askSeenMember`，用滑卡看到的名字找人。两个回答分开记，按姓名找到也不算第一次推荐命中。助手可能直接弹出说明书，需等其核对完毕。如果上轮截图停在“正在核对本场画像”，取证却按没有卡片结束，人工核对后才可在剩余授权内单独执行一次 `confirmDirect`，另留原图和原话。
- 访谈、选图审核、对话找人或申请理由可能调用模型。只有负责人获得本轮确认、核对发给模型的数据并设好费用上限后，才在单次进程内传入 `LAUNCH_PAID=confirmed`。这个开关本身不计费也不限制开支。不能把密钥放进脚本参数、走查目录或浏览器。遇到模型没有回答，记录原话与耗时，保留原草稿并按页面提示手填。
- 第 18 步只暂停本轮独立 LibreChat，保留网页和业务服务，禁止对外模型调用。经确认后为该次进程同时传入 `LAUNCH_SILENCE_READY=1` 和上述授权标志。看到错误后点击“直接填表”，随后恢复本轮依赖并核对健康状态。
- 查看输出目录的 `state.json` 断点、`shots.jsonl` 图注和 `shots/` 图片。`failure-步骤名.png` 是故障发生时的画面，修好后也会保留，不能据此判定仍在失败。核对 `issues.jsonl` 和 `downloads/` 中的原文、导出物。只有筛过的虚构内容能用于评审。

## 在四个真实页面上看样子

使用原来的走查目录，另起一个没有付费开关的终端。活动仍开放，至少有一支队伍，评选时已有作品，林禾收件箱里有收到的申请。分别在 `LAUNCH_WIDTH=390` 和 `1440` 下执行 `node scripts/launch/preview/take.mjs home team contest inbox`。用 390 宽另执行一次 `node scripts/launch/preview/take.mjs characters`。输出仍在 `shots/`，用宽度、页面和配色标识，带 `detail` 的图记录下半屏。选样只在当前浏览器中临时叠加样式和原创插画，刷新回到原样。

## 编写入口时的约定

共用参数 `c` 由主代理提供。每个角色有独立的浏览器上下文，无预置登录。不要将用户身份、密钥、Cookie 或隐私内容写入状态文件。

- `c.origin` 本机站点。相对链接的基准也是它。`c.names[role]` 是本轮虚构姓名。`c.state` 是仅含本轮业务标识、链接、步骤等的普通对象。`await c.save()` 在关键动作之后保存，以便断点重跑。
- `await c.page(role)` 取角色当前 Playwright Page，初次为空白页。`await c.go(role,path)` 直接前往本机页面，返回 Page。`await c.login(role,returnTo="/events")` 走本机登录及网页注册，返回落地 Page。`await c.register(role)` 在当前页已点登录、进入模拟 OIDC 选人或注册表单时，以该角色继续，返回 Page。guest 不调用登录。没有登录状态时每步可重新登录，登录结束前别切走。
- `await c.read(role,path)` 用该页自己的身份读取 /api/ 下只读 JSON。禁止由此写入。当前批次内同一浏览器上下文复用，跨批次用相同登录身份。
- `await c.shot(role,"01-published","手机上出现海报和链接")` 截该角色当前网页视口。编号两位线号加短横线和英文小写数字，可追加短横线，全程不重复。可用第四参数 `{ page, fullPage: true }` 换页或拍长页。先等真实结果，图注写用户能看到的变化。交互双方各留证据。
- `c.file("poster.png")` 返回仓库外本次目录里的绝对路径，供下载等。`await c.picture(role)` 返回一张原创虚构插图的 PNG 路径。`await c.scan(path)` 识别真实下载图或二维码截图中的内容。仅打开本机链接。
- `c.ai` 仅主代理单独明确允许时为真。所有可能调用模型的动作须先核对。发现 AI 问题用 `await c.issue({ id, prompt, reply, note, ms })` 原话记录，id 是截图编号，不写改规则的建议。AI 卡住时以手填继续。不能改 AI。
- `c.state.hack` 和 `c.state.outing` 分别存 `{id,code,invite,home,manage}`，后三者都是站内 URL 或路径，`hack.checkin` 为签到链接。板块和活动进度需要记录的其余字段放在该对象。可用 `c.state` 的其他独立键保存步骤标记和截图索引，不能存用户登录状态。
