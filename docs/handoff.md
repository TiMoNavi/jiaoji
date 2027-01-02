# 项目全局与交接（2027-01-02）

从这里查看交集的产品目标、当前进度和待确认事项。

从 2026-12-25 起由朋友的 Codex 推进。任务见 [KICKOFF.md](../KICKOFF.md)，分支和停点按 [AGENTS.md](../AGENTS.md) 执行。停点 3、3B 分开确认。

## 当前交接

2027-01-02，按 [#58 最新批复](https://github.com/TiMoNavi/jiaoji/pull/58#issuecomment-8295071433) 从 `codex/visual` 开出 `codex/launch` 并合入 `origin/main`。交付范围见[停点 5 清单](reviews/stop-v.md)。只做四页样式对照，实际网页走查仍保留现有样式。正在用的方案和个人说明书不随选样更换，未部署。

- [手机和电脑对照](https://github.com/TiMoNavi/jiaoji/blob/52974ea42d5250ec883e0f5b038bdbf7a0a1ba57/README.md)包括主页、组队、比赛和收件箱。推荐潮蓝与小黄鸟。等产品方选样和确认停点 5，不扩到其他页面。
- [八条实走结果](launch/README.md)列出两边的结果、修复和遗留。名单两份各 7 条，均已实际下载。按需求找人没有命中，按姓名复核才成功。照片仍待审核，访谈耗时较长。见[逐轮原话](launch/ai-issues.md)。
- [八条网页走查怎样跑](../scripts/launch/README.md)说明了用真实服务和本机模拟登录的边界。付费环节仅由负责人取得当轮确认后执行。
- [本机演练结果](launch/rehearsal.md)涵盖两个版本的启动和退回、自动备份、恢复到空环境、故障提醒和单次 300 人签到。另见[操作步骤](launch/operations.md)、[预算和真机清单](launch/preparation.md)及[决定记录](design/10-decisions.md)。

### 停点 V · 产品方要求继续修订

2027-01-01，产品方在 [#57](https://github.com/TiMoNavi/jiaoji/pull/57#issuecomment-8283250052) 明确“停点 3B 通过”，取消原阶段 4。按[批复](reviews/stop-3b-pass.md)从 `codex/phase-3b` 开出 `codex/visual`，先合入 `origin/main` 和 `origin/claude/ai-voice`。2027-01-02 送审停点 V，产品方未通过，要求重新选样并先做上线演练。

- [手机和电脑对照](https://github.com/TiMoNavi/jiaoji/blob/5a3f3d5bf2d3b1f28c48a2437b7db9a7b40b7165/README.md)、[首次打开到组队](https://github.com/TiMoNavi/jiaoji/blob/5a3f3d5bf2d3b1f28c48a2437b7db9a7b40b7165/review/visual/arrival.mp4)和[验收说明](visual/README.md)收在一起。沿用样稿的 38 张 WebP，场景及颜色放在类型说明里，图标随步骤和板块走。个人说明书、分享长图、活动流程与权限保持原样。
- 两次约 190 秒的找人都慢在选好人之后。写理由和核对共用时限。使用真实 LibreChat 和虚构资料，三次首卡分别为 9.848、10.342 和 10.748 秒。见[五段原文](visual/assistant.md)、[分工](visual/team.md)和[决定 D132–D134](design/10-decisions.md)。

### 停点 3B · 已通过

2026-12-30，产品方在 [#57](https://github.com/TiMoNavi/jiaoji/pull/57#issuecomment-8224707208) 收下 7 个服务、可安排步骤、板块说明、海报和扩展手册。三个选择均按 A，要求重做发布和管理。2027-01-01 按[批复](reviews/stop-3b.md)重新送审，停在停点 3B。没有合并 #57，也没有开始阶段 4。

- [先看一场休闲局的连续录屏](https://github.com/TiMoNavi/jiaoji/blob/4080c29787140977a6158e3d7e863c2e2ef2cbef/review/phase-3b/revision/publish-casual-390.mp4)，再看[三种进度、四栏双端截图](https://github.com/TiMoNavi/jiaoji/blob/4080c29787140977a6158e3d7e863c2e2ef2cbef/review/phase-3b/revision/README.md)和[原功能的位置](phase-3b/revision.md#旧栏目到哪里找)。
- [逐项检查](phase-3b/revision-checks.md)核对七个模板、名单与候补、可撤销审核、通知、旧库、助手和五项修复。[分工与复核](phase-3b/revision-team.md)列出所有工作窗口。[D129 至 D131](design/10-decisions.md)记录产品决定。
- 新建先确认类型和谁能来，第三屏直接发布。后台用首页、报名的人、现场、设置。开始前的准备项不妨碍发布，缺内容的板块不对参加者和助手开放。时间待定仍在报名，手动推进才直接开始。只有创建者能取消场次。

### 上轮通过的内容及前置条件

产品方于 2026-12-29 在 [#56](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8187957029) 明确“停点 3 通过”，同日[补充服务合并要求](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8188431824)。按要求先合并服务，再完成阶段 3B。原话和最新状态见[进度](progress.md)。

- [2026-12-30 交付存档](phase-3b/README.md)包括[后台与海报图册](phase-3b/gallery.md)、[五场虚构活动](phase-3b/verification.md)、[三次独立试加](phase-3b/trials.md)、[起草和助手](phase-3b/ai.md)、[启动与报名对照](phase-3b/services.md)及[逐表升级](phase-3b/upgrade.md)。
- 今后加内容从[开发手册](extending/README.md)开始，先确定已有引擎能否表达。带外部代码的版本由平台和本场主办方分别同意。试件只保存了补丁和验证记录。
- 停点 V 已在本机真实 LibreChat 验证找人与问活动，画像访谈未在本轮重测。

### 阶段 3 历史记录

产品方在 2026-12-26 确认“停点 1 通过”，又于 2026-12-27 在 [#55](https://github.com/TiMoNavi/jiaoji/pull/55#issuecomment-8114203300) 确认“停点 2 通过”，四项均选 A。阶段 3 从 `codex/phase-2` 继续。优先完成活动主页和个人说明书，首批手机图已先交。停点 3 后续四轮修订如下。

2026-12-29，产品方在 [#56](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8177041946) 要求修订三处，又[补充](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8178479037)本轮的可扩展性要求。按[第四轮批复](reviews/stop-3-round-4.md)重新送审。先看[个人主页与活动助手的两段录像](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/README.md)，再看[逐项核对](phase-3/revision-4.md)、[八对申请](phase-3/revision-4-drafts.md)和[十二问的原文、核验和用量](phase-3/revision-4-assistant.md)。

- 个人主页和场内完整画像共用“联系我”。底部跳转到正文。能不能看、能看哪一项都在交付前复核。老图沿用本人权限。添加二维码种类看[种类说明](../packages/schema/src/contact-methods.ts)。
- 起草前先读双方获准的资料，选择按本版话题编号核对。助手要解释找人依据和图上的数据。找人、起草和助手都无权读取联系渠道。
- [第四轮留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8178975262)已确认主办方后台样稿，后由阶段 3B 实现。

### 第三轮记录

产品方于 2026-12-28 在 [#56 第三轮留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8153094367) 回复“停点 3 还不通过（第三轮）”。这次按[第三轮批复](reviews/stop-3-round-3.md)修订。该轮未包含扩展标准、团队和项目海报。

- 当时的[手机录屏与双端图册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/README.md)，再看[第 9 节复核](phase-3/revision-3.md)、[申请草稿](phase-3/revision-3-drafts.md)、[名单与缺席原因](phase-3/revision-3-roster.md)和[助手五轮实测](phase-3/revision-3-assistant.md)。分工、检查、费用和限制见[进度](progress.md)。D117–D122 记录新决定。
- 活动助手在同一段对话里回答日程、找人和展示能力图。查原话时再核授权。全场图按人去重，主办方没有开放名单就不能查看。对话按主要需求逐批判断，刷卡只排序。照片缺省时沿用自带卡通头像。简卡保留横向 16:9，理由放在对话里。
- 进入星球后，核对前不能发、看不到人。名单未开放时有光点和说明，名单已开放时最多展示 24 个可推荐的人。点选与重返页面都要重新核对。长按过场随刷卡页停用清除，浏览器后退不会自己再跳入。
- 同意一次成为好友。双方只见对方允许给好友看的联系渠道。每人每场每天默认发 20 次，积压 20 条暂停推荐。撤回已送达的申请后，同场同方向默认再发一次。`CONTACT_WITHDRAW_RESEND_LIMIT=0` 可禁止重发。补一句、跨日或重新入场不恢复重发次数。
- 说明书电脑正文栏 820 像素，手机保留左头像、右文字与并排快捷入口。本人发布前可逐条勾选不超过 20 字的经历摘要，完整说明书保留原文。

### 此前送审

2026-12-28，产品方在 [#56 第二轮留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8141020754) 要求保留刷卡和三层信息，改进画像、卡片、星球和手机报名。见[第二轮复核](phase-3/revision-2.md)与[云朵实测](phase-3/round-2-cloud.md)。第一轮批复见 [#56 早期留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8124260103)。

- [刷卡、星球和分步填资料](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/README.md)及[第一轮修订的核对记录](phase-3/revision.md)。D109–D112 记录第一轮变化。
- 首次送审的[图册和六条双端录像](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)、[六个身份的走查](phase-3/walkthrough.md)和[停点 3 复核](phase-3/verification.md)。评审分支只放样例，不合并。
- 看[重构对照和删除清单](phase-2/refactor.md)，再看[能做什么及样例](phase-2/capabilities.md)。前者核对旧功能，后者覆盖新规则。
- 看[服务和数据归属](design/19-as-built.md)、[浏览器检查](../apps/app/test/pages/README.md)和[端到端检查](../scripts/e2e/README.md)。前一轮结果见[停点 2 复核说明](phase-2/verification.md)，分支、命令与中途失败见[进度](progress.md)。
- [离线线框](product/README.md#怎样试走)用于追溯设计。[产品验收表](product/plan.md)对应 U01–U12、B01–B32、R01–R07。[决定记录](design/10-decisions.md)从 D96 起解释本轮变化。

## 1. 这是什么

给主办方和参加者的线下活动软件，单场按 100–300 人设计，覆盖黑客松、学院活动、学术会议、论坛和休闲局。活动是主线。画像用于推荐、本人主页和分享图片。三项结果分开看，活动办完，有人愿意分享主页，有人通过推荐聊上且有帮助。先试 30–50 人黑客松。

## 2. 最近拍板的事

- 审批中等通过，取得资格直接进活动。按主办方海报、本场步骤和主线、“我的画像”和“活动助手”或本场开放的推荐入口、已开启的入口、通知、当前和下一环节排布。主线只给建议。未发布画像时，发现、对话找人和队伍找人暂不可用，本人也不进入推荐。其他板块照常使用。
- 注册收称呼和本人联系方式。进入活动时主办方逐题询问，默认只给主办方。需要联系方式必须另设题并说明用途。明确映射的身份和技能带到本人草稿，核对、修改或移除都不改原答卷。本人发布并允许推荐后才可用。名单和主办方专用答案不带入。下一场先核对能用的内容。
- 本人画像跨场沿用。发布前可预览简卡、卡片、完整画像和分享版。“我需要”按场保存，普通模板默认本场成员可见，论坛默认只用于推荐。仅同场卡片和完整画像可显示仍生效的成员可见需要。公开页、链接预览和长图都没有本场需要。
- 没开的板块不露入口，已开但还没到时间的注明何时可用。休闲局破冰打开双人问答，签到在小步骤和入口中。重发主页须重新选择是否对外公开。关闭被推荐不影响已获准者主动找人。默认时区为上海。主办方可调整 1–12 个步骤，每段 0–5 个小步骤，也可不定时间。黑客松按组队、开发、路演优先看协作意愿、排障经历、作品署名，具体要求优先。
- **后端要生产级、好扩展**：微服务，模块边界和数据归属清楚，能单独新增和修改。最终要能上线、能推广。
- **活动功能要全**：除了报名，还要日程、签到、组队、项目作品、比赛、打卡、抽奖，以后还会有小游戏和更多流程。
- **功能做成可拼装的模块**：组队、项目看板、日程各自独立，办比赛就是拼起来。
- **规则要能选**：审批与否、名单是门槛还是直通还是只帮填资料，由主办方决定。
- **助手能配置**：参与者用活动助手问信息、找人，对话里直接出人物卡片和详情；主办方决定有哪些助手、各自能访问什么。以后可能加主办方助手，权限要管好。
- **协作方式**：用大白话汇报；能自己判断和推进的就做完，不要一步一问。用户不熟后端术语。

## 3. 现在的结构

用户从 `apps/app` 的一个入口访问产品。`apps/site` 负责未登录也能看的网页，`apps/devtools` 只用于开发预览。功能包位于 `packages/features`，共用页面能力在 `packages/web-kit`，前端请求统一经 `packages/api-client`。服务之间不共读业务表。

- `apps/api` 和 `apps/gateway` 同进程，负责路由和页面拼装。`apps/worker` 另行转发事件和处理后台任务。
- [七个业务进程](design/19-as-built.md)为账号、文件、活动、联系方式、画像、找人、对话。15 个原模块仍各有目录和测试，除分享外各有自己的数据分区。合并不搬表。报名、名单和现场板块归活动组，共享事务锁序。
- 画像跨场使用，推荐只读当前场次授权的证据。联系方式密钥只给 `contact`。访谈、工具调用和活动助手通过 `agent` 对接 LibreChat。

## 4. 做到哪了

- `#53` 的名单内容已移入阶段分支并补测，不再单独合并。三种报名方式和两种名单用途分开。只用学号时，可有多个真实申请等待核对，只能批准一个。创建者注销后不再新入场。
- 通知、分场签到、队伍、项目、评分和抽奖都有可操作的页面和联调样例。主办方本人参加也遵守截止，处理他人内容、授权补签和有效评分窗口另行判断。同名补签可核对本次编号，多厅统计分人次和人数。收藏报告后读资料须有授权，被撤回后旧地址也会失效。
- 从主导航“找人”刷卡，点云朵问当前人，长按或搜索进入星球。未发布也可以问日程。看到的人须符合在场和授权等条件。点头像或简卡读同场说明书。右滑先开窗，改好理由再发。收到的申请在消息和刷卡两处都能同意、看原话和对方允许公开给同场的完整画像。
- 到期提醒和 30 天后清理按场执行，保留匿名统计与独立同意的联系。注销会清理与本人有关的数据。消费组恢复依赖队列仍保留消息，早先已删明细无法补出历史总数。详见 D83–D89。本人选中的资料按回执核对，旧推荐按原对话或原卡片重新核验。署名、时段和追问保留逐人依据，详见 D90–D95。

## 5. 验证范围

[进度](progress.md)记录命令、版本和中途失败。[第四轮核对](phase-3/revision-4.md)区分了真实模型调用、网页回放、模拟登录、真实网关和数据库测试。首次评审及前两轮的浏览器、构建和启动结果只说明当时的版本，见[第二轮](phase-3/revision-2.md)、[第一轮](phase-3/revision.md)和[首次送审记录](phase-3/verification.md)。

## 6. 接下来做什么

停点 3 看[第四轮评审](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/README.md)的两段手机录屏，再对照解锁前后的完整画像、八份申请和十二次助手回答。该轮已通过。停点 3B 也已通过。现在看[停点 V](visual/README.md)，等产品方确认。

原阶段 4 已取消。真机、报警、备份、上线与回退步骤等到产品方决定正式上线时再安排。现场板块的并发写入会排队，300 人同时签到等指标须实测。域名、部署、真实登录和发消息另经批准。转让创建者、未注册嘉宾展示、自建助手等以[后续规划](product/plan.md)为准。

## 7. 接手前要知道

- 先读 `docs/progress.md`。只推 `codex/` 分支，主分支由产品方合并。GitHub 检查过去遇到过账户计费限制，按实际结果记录。
- 新机器用 Node 24 和锁文件指定的 pnpm。Windows 在独立检出使用 LF，测试并发不足时用 `--maxWorkers=1`。已有的 22 份组件原件不可直接拆改。
- 先备份数据库和本地配置。用 `sh infra/gen-env.sh` 补齐服务凭据，按迁移、角色授权的顺序升级。宿主机要用可连通的地址。生产消费者和事件转发须显式开启。整套启动检查只为测试子进程覆盖变量。仍在隔离环境中执行，先备份配置，结束后核对并还原。
- 实际 AI 测试只用获准的 DeepSeek 和虚构输入，累计上限 100 元人民币，每轮执行前通过 Codex 确认范围和金额。不上传真报名、真人样张、仓库资料或密钥。仓库和评审的公开范围按 D97，未获得新授权不扩大范围。
