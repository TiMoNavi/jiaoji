# 停点 3 第一轮修订 · 找人和信息采集

2026-12-28 · [产品方批复](../reviews/stop-3.md) · [合并请求 #56](https://github.com/TiMoNavi/jiaoji/pull/56) · [手机和电脑对照图册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/README.md)

先看 [右滑到认识一个人](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-1/swipe-390.mp4) 和 [从星球搜索到两张简卡](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-1/planet-390.mp4)。前一段看何时发出、何时能交换，后一段看长按、输入和看完整画像。两段录屏都没有展开联系方式。主办方和参加者可以对照看[第一场与第二场怎么填](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/steps.md)。

## 批复第 8 节逐项核对

| 要求 | 怎么核对 | 依据 |
| --- | --- | --- |
| 先看批复，再改 | 已读 [#56 留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8124260103)，把包含批复和两份样稿的 `8eb6b55` 合入阶段分支。按顺序走过两份样稿、比对旧规则和现有实现 | [合入记录](https://github.com/TiMoNavi/jiaoji/commit/9665928) · [替代旧规则的 D109–D112](../design/10-decisions.md) |
| 真页面逐项操作 | 从活动进入，左右滑、按钮、方向键、看完整画像、侧栏、问云朵、长按或点搜索、缩小与恢复、连跳三人、刷完再找。输入明确的找人要求能带话过去 | [刷卡](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/cards.md) · [星球](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/planet.md) · [操作脚本](../../apps/app/test/pages/phase3/revision/search-pages.mjs) |
| 两人交换 | 一对从收件侧栏同意，另一对在反向卡片上先取消、再确认。两边各自核对实际可见的渠道。另测左滑撤销、4 秒内撤回、送达后撤回、先放着和补写一句 | [来信与撤回](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/contact.md) · [双账号](../../apps/app/test/pages/phase3/revision/dual.mjs) · [补写和并发](../../services/contact/test/swipes.test.ts) |
| 同一项只问一次 | 注册时退出再回来，第一场提交后在画像里修改，核对原答卷没变。本人发布，第二场只核对已有项、填新题和本场需要。画像不用重做 | [两场答卷](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/steps.md) · [画像步骤](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/profile.md) · [浏览器核对](../../apps/app/test/pages/phase3/revision/journey.mjs) |
| 私有信息不被带出 | 使用能辨别来源的虚构文本。分别检查答卷、草稿、模型输入、推荐返回值和实际渲染，见下表 | [带入规则](../../services/roster/test/forms-reusable.test.ts) · [发布边界](../../services/profile/test/registration.test.ts) |
| 一份画像四种展示 | 本人可在最后一步切换查看。同场需要分可见和私密两种。分享版与公开网页都没有本场需要 | [四个视角](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/views.md) · [访客与长图](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/share.md) · [同一份数据的展示测试](../../packages/features/profile/test/profile-views.test.ts) |
| 两段手机录屏 | 第一段用真实网关、虚构账号和自选插画头像，第二段在真页面重放获准的模型实测结果。两段均为 390 × 844 的无声 H.264 MP4，时长分别为 35.28 秒和 26.52 秒。用二维码识别程序检查 140 张图和 1,545 帧，均未读出二维码 | [录制和复查办法](../../apps/app/test/pages/phase3/README.md) · [画面目录](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/README.md) |
| 再次停下 | 原话、检查、未验证项目记在[进度](../progress.md)，更新同一个 #56。等待产品方确认，未开始阶段 4 | [原评审记录](verification.md) |

## 什么时候能看到什么

| 位置 | 实际核对的边界 | 可重复的检查 |
| --- | --- | --- |
| 注册和报名 | 称呼、联系方式本人可改。联系方式默认不交给主办方。单独设联系方式题要写用途。主办方专用答案、名单建议不会因为以后改题就流入画像 | [主办方设题](../../apps/app/test/pages/phase3/admission.mjs) · [字段映射](../../services/roster/test/forms-mapping.test.ts) · [再次报名](../../apps/app/test/pages/phase3/admission-steps.mjs) |
| 画像与访谈 | 身份、技能带给本人核对，不直接给访谈工具。核对、删改和放弃均保留原答卷。未发布或未授权的事实不能用于推荐 | [登记来源与授权](../../services/profile/test/registration.test.ts) · [撤销和换版](../../services/match/test/member-data.test.ts) |
| 刷卡与简卡 | 推荐不读联系渠道。称呼、卡片文案夹带的联系方式要过滤。私密需要不给另一方看，只说此人能帮你什么。卡片没有社交账号 | [卡片和来信](../../services/match/test/card-delivery.test.ts) · [同场需要](../../services/match/test/needs.test.ts) · [展示字段](../../packages/features/profile/test/profile-views.test.ts) |
| 云朵和星球 | 刷人、看详情和从队伍找人都不发起模型请求。提问限当前获准引用的事实，切换人物、撤回或核对失败要停止。本人点击才会发请求 | [云朵输入和用量](../../services/match/test/discovery-question.test.ts) · [问答和动作](../../packages/features/discovery/test/cloud.test.ts) · [工具与网页](../../apps/app/test/find-people.test.tsx) |
| 完整画像与长图 | 同场完整画像按双方意愿展示联系方式，需主动展开。分享图片默认带可分享的文字渠道和公开主页码，分别可去掉。只有本人看过成品才能保存或分享。扫码页即便已登录也用访客视角 | [分享成品](../../packages/features/profile/test/share-image.test.ts) · [开关和重做预览](../../apps/app/test/pages/phase3/share-image.mjs) · [扫码权限](../../apps/app/test/pages/visibility.mjs) |

本机另外用两种宽度、两种内容量共 4 次生成默认分享版，直接在内存解码，逐次打开本人主页并核对访客视角。只公开去掉两项的下载成品。[第 7 节的小改](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/home.md)还有开放时间单行、休闲局五入口手机三加二和电脑一排。长图下方补了“交集”，第一段录像中的乔岚使用自己上传的虚构头像。

## 200 人每人右滑 10 次，会不会没人可看

同一场共 2,000 条不附言请求，全部尚未处理。不选自己、同一个人不发两遍、两人互相想认识只算一条。下表只算**因请求积压而暂停推荐的人数**，不预测真实社交结果，也不改变原有推荐排序。

| 分配方式 | 每人收到 | 旧规则，合计 5 条即暂停 | 新规则，空请求 20 条才暂停 |
| --- | --- | --- | --- |
| 固定种子 20261227 随机分配 | 2–20 条 | 194 人 | 1 人 |
| 每人正好收到 10 条 | 10 条 | 200 人 | 0 人 |

[模拟用例](../../services/match/test/exposure-simulation.test.ts)直接使用推荐服务判断。附言和空请求分开数，任一达到上限即暂停。空请求后来补话会转入附言组，收件人点“先放着”仍是待处理，发件人不会收到通知。[触发与恢复](../../services/match/test/exposure-pending.test.ts)和[通知合并与撤销](../../services/notify/test/introductions.test.ts)另测。

| 本轮采用的默认值 | 如何调整 |
| --- | --- |
| 5 条附言或 20 条空请求暂停被推荐 | 由推荐服务的 `MATCH_PENDING_WITH_MESSAGE` 和 `MATCH_PENDING_WITHOUT_MESSAGE` 调整 |
| 每人每场每天 20 次无留言请求 | 联系服务的 `CONTACT_DAILY_BLANK_LIMIT`，按上海自然日。4 秒内撤回不记，连刷送出上一条，送达后撤回或补写不退次数。用完仍可写话联系 |
| 同场短时间多人来信合并提示 | 通知服务的 `NOTIFY_INTRODUCTION_WINDOW_MS`，默认 5 分钟。打开时按仍然有效的来信显示 |

## 走查中改过的地方

| 遇到的情况 | 改完再看 |
| --- | --- |
| 有些人第一次打开填写页和预览时，两边拿到的草稿版号相差一版，第一次保存就会被拒绝 | 两处共用首次打开草稿的处理。用 3 个新账号核对读取、保存和重读。只打开页面不会算作已填写，另一标签页用旧版号仍会被拦住。[首次保存和旧版检查](../../services/profile/test/first-step.test.ts) |
| 撤回后立即重发，等待回执时有一刻又出现“已撤回” | 再右滑时清掉上一次的成功提示，保留需要处理的错误。撤回期结束到有结果之前显示“正在发送请求…”。[延迟回执复查](../../apps/app/test/pages/phase3/discover.mjs) |
| 右滑最后一张后立刻换批，计时器随页面消失，5 秒后仍没有请求 | 站内换批或去星球时保留撤回机会，送达或本人撤回后再继续。强制关闭浏览器会中断客户端倒计时，重开后应查看发件箱。390 和 1440 两宽下，换批各送达 1 条，撤回跳转各 0 条，核对失败各 0 条并保留错误提示。[三种操作](../../apps/app/test/pages/phase3/discover-departure.mjs) |
| 侧栏点“看看”后卡片展开在手机下方，视野外的理由一直没有加载 | 只在本人展开时把这一行移入可见区域。暂放后也在原按钮处显示回执，手机和电脑都检查了这行文字没有被挡住，仍能继续同意 |
| 取消反向交换后立刻按右键，比重新核对卡片更快 | 保留重新核对。自动走查等操作恢复，再验证取消不交换、同意才交换 |
| 服务拆开运行时，合并通知没有权限核对来信 | 只允许通知服务调用批量核对，单库和分库均核对合并、撤回、读权限 |
| 从卡片带话去星球，回复刚到时同一句短暂出现两次，首轮结果还会滚到选项区 | 等待和收到回复共用一个气泡。首轮从招呼、本人原话和第一位候选人开始读，后续继续跟随新消息。两种宽度都拦住回执、再放行，确认只提交一次，原气泡保留。开启减少动态效果时直接换画面 |
| 云朵回答里的编号、介绍中断和推荐撤回 | 气泡去掉内部编号。暂时失败只保留本人未发出的文字，恢复后仍须本人确认。授权失效立即撤下旧卡片 |

## 实测范围

本机 Chrome 走过 390 和 1440 两宽。邀请、两场答卷、发布、双账号和同意后的读取另用本机 PostgreSQL、Redis、网关及模拟登录复查。完整命令、检查结果和重试见[进度记录](../progress.md)。试验使用虚构资料，公开画面不显示联系内容。常规截图使用可重复的页面样例，访客和下载长图另用真实的本机手填发布。

本机另用独立的 Docker 项目、测试配置和新建数据卷重跑整套启动。18 种应用镜像逐一构建，迁移与核心接口共用镜像。临时虚拟机不能直挂本机文件，初始化脚本和 LibreChat 配置逐字节校验后只读挂入。登录组件沿用同版安装文件，核对原镜像文件清单后只读挂入。它会替换自己的升级脚本，第一次被只读目录拦住，改在内存中单独准备这个小目录。保留原脚本的 420 秒上限和全部 14 个地址，仅在本机限制同时新建的 Docker 连接数。

改完后第一次运行 42.49 秒。随后全部 25 项停完，确认运行数为 0，保留测试卷再一次启动，耗时 83.83 秒。两次均有 23 项健康、后台任务正常、迁移退出 0。健康入口返回 200，13 个使用无效会话的请求均返回 401。没有调用付费模型或实际登录外部账号。

经批准，DeepSeek Flash 用虚构文本实测云朵回答与星球找人。首轮 10 次约 0.056566 元，补测 16 次约 0.077948 元。共收到 26 次用量回执，输入 35,973 个 token，输出 7,821 个 token。按[官方用量单价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)保守估算，本轮共约 0.134514 元，历次累计约 0.852886 元。未查询实际账单。浏览器录制只重放已核对的回复，不会重新扣费。

未在实体手机、微信或 Safari 上测试，键盘用缩小浏览器可见区模拟，扫码由程序解码。没有接生产登录、真实存储和外部审核，未让真人互相联系。未部署，未开始阶段 4。
