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
| 9 | 04 | share | maker 复制链接和长图，外部 guest 另一浏览器查看，再撤回公开分享，保留活动内画像 |
| 10 | 05 | meet | partner 和 maker 通过滑卡和对话看人，双方同意互见。另一个人先放着。关推荐后再次核对 |
| 11 | 06 | project | maker 建队、partner 加入，写“转角路标”作品、图片与海报，visitor 扫码看作品、申请，judge 打分、观众投票。02 的组队与此步共用 |
| 12 | 02 | onsite | 打卡和抽奖，与 host 配合操作 |
| 13 | 01 | results | 公布比赛，切换步骤并结束，核对其他人看到结果 |
| 14 | 02 | feedback | 参加者填反馈 |
| 15 | 01 | closeEvent | 发回顾、导出名单 |
| 16 | 07 | casual | host 建“河岸散步局”，walker 直接报名、破冰、广场照片和回顾，好友 peer 见证 |
| 17 | 08 | trouble | 独立临时事故场次，双击提交、活动取消。AI 无回应单独演练，不能替换回答 |
| 18 | 08 | silence | 在本机暂停本轮对话依赖期间，核对无回应时的反馈和出路 |

共用参数 `c` 由主代理提供。每个角色有独立的浏览器上下文，无预置登录。不要将用户身份、密钥、Cookie 或隐私内容写入状态文件。

- `c.origin` 本机站点。相对链接的基准也是它。`c.names[role]` 是本轮虚构姓名。`c.state` 是仅含本轮业务标识、链接、步骤等的普通对象。`await c.save()` 在关键动作之后保存，以便断点重跑。
- `await c.page(role)` 取角色当前 Playwright Page，初次为空白页。`await c.go(role,path)` 直接前往本机页面，返回 Page。`await c.login(role,returnTo="/events")` 走本机登录及网页注册，返回落地 Page。`await c.register(role)` 在当前页已点登录、进入模拟 OIDC 选人或注册表单时，以该角色继续，返回 Page。guest 不调用登录。没有登录状态时每步可重新登录，登录结束前别切走。
- `await c.read(role,path)` 用该页自己的身份读取 /api/ 下只读 JSON。禁止由此写入。当前批次内同一浏览器上下文复用，跨批次用相同登录身份。
- `await c.shot(role,"01-published","手机上出现海报和链接")` 截该角色当前网页视口。编号两位线号加短横线和英文小写数字，可追加短横线，全程不重复。可用第四参数 `{ page, fullPage: true }` 换页或拍长页。先等真实结果，图注写用户能看到的变化。交互双方各留证据。
- `c.file("poster.png")` 返回仓库外本次目录里的绝对路径，供下载等。`await c.picture(role)` 返回一张原创虚构插图的 PNG 路径。`await c.scan(path)` 识别真实下载图或二维码截图中的内容。仅打开本机链接。
- `c.ai` 仅主代理单独明确允许时为真。所有可能调用模型的动作须先核对。发现 AI 问题用 `await c.issue({ id, prompt, reply, note, ms })` 原话记录，id 是截图编号，不写改规则的建议。AI 卡住时以手填继续。不能改 AI。
- `c.state.hack` 和 `c.state.outing` 分别存 `{id,code,invite,home,manage}`，后三者都是站内 URL 或路径，`hack.checkin` 为签到链接。板块和活动进度需要记录的其余字段放在该对象。可用 `c.state` 的其他独立键保存步骤标记和截图索引，不能存用户登录状态。
