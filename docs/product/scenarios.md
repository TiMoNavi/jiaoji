# 五场活动，先入场，再按需制作和使用画像

[首页](README.md) · [规则](mechanisms.md) · [功能编号与验收](plan.md) · [在浏览器里试走](wireframes/index.html)

2026-12-26 · 主干 `23cb112`。表里的需求来自 [开工说明第 3 节](../../KICKOFF.md)、[产品规划第 2、8 节](../design/20-product-plan.md)和 [D62、D66、D68–D74](../design/10-decisions.md)。以[产品方批复](../progress.md)为准。按[第二轮批复](../reviews/stop-1.md)修订主页与个人说明书，已通过停点 1。人物、场地、人数、偏好和批复未定的操作细节均为**猜的**。

2026-12-27 · 主页入口和休闲局破冰已按 [D96](../design/10-decisions.md) 更新，代码依据仍保留停点 1 时的版本。

一个格子有两个动作时分别标明。**已有**只说明在主干找到代码，末尾可查证据。**要改**沿用现有能力调整。**要做**主干缺少。**不做**本版没有。线框图用虚构结果模拟身份交接，真实用户只能做自己有权限的那一步。

每行末尾的画面编号可在本地打开，直达对应操作。相邻步骤共用一个画面时编号会重叠。B、U 编号对应[开发与验收表](plan.md)，B32 的到期清理和故障恢复适用于全部场景。

## 谁在办

| 场景 | 活动前手里有什么 | 现场最怕什么 | 收尾要交什么 | 对应组合 |
| --- | --- | --- | --- | --- |
| H 黑客松 · 河岸创作夜 | 120 人，缺队友、导师和评委名单 | 新手落单，重复交件，评委评到自己 | 成绩、作品、有没有聊上 | 审批、组队、看板、附件、比赛、按时段找人 |
| S 学院 · 迎新体验课 | 180 人的班级名单、帮忙的学生干部 | 冒领学号、代签、漏签 | 按班核对的签到表 | 仅名单、核验码、报名题、补签、导出 |
| C 学术会议 · 田野方法会 | 两个会场、150 人、讲者和报告安排 | 走错会场、调场漏通知 | 场次到场数、方法交流反馈 | 分场日程与签到、嘉宾、公告、发现 |
| F 企业论坛 · 循环材料日 | 100 个名额、受邀嘉宾和普通申请 | 嘉宾卡在审批，需求被竞争者看到 | 审批和匿名连接总数 | 审批加直通名单、私密需求、能力开关、移出 |
| P 休闲局 · 纸桥同好会 | 1 人发起，30 人小试点 | 建场太慢、打扰、抽奖不公平 | 奖单和活动反馈 | 直接进、打卡、签到抽奖、广场相册、举报、复制 |

## 谁能做什么

| 身份 | 何时出现 | 眼前的事 | 不能借身份做的事 |
| --- | --- | --- | --- |
| 创建者 | H 建场、P 复制 | 发布、设管理员、结束、复制 | 不能看别人只用于推荐的需要 |
| 管理员 | H 审批、S 导入、C 调场 | 改活动、管板块、其他职责与报名 | 不能任免管理员、结束、删除或复制 |
| 工作人员 | S、C 到场 | 展示签到码、补签、确认任务 | 不能导出报名答案或改规则 |
| 评委兼普通成员 | H 评审 | 只在被指定的比赛评分，其他时候当成员 | 不给自己的项目打分，不能公布结果 |
| 嘉宾兼讲者 | C、F | 看本人日程、发布自己的资料、申请介绍 | 嘉宾标识不带管理权 |
| 普通成员、队长、申请入队者 | H、P | 找人、提交、加入、打卡，队长处理本队申请 | 不能用队长身份审批活动报名 |
| 未登录访客、已登录待审批者 | H、F 报名 | 看邀请和自己的进度，注册后申请 | 待审批不能读场内资料 |
| 拒绝、退出、被移出的人 | F 审批和现场 | 被拒可重申，退出后按报名规则再进，被移出须等管理方放回或解除重报限制 | 旧链接和旧身份不能恢复权限 |
| 制作画像的本人、同场读者、未注册收件人 | H 制作、C 沿用、F 看完整主页 | 本人改草稿并发布，读者在各自获准范围内看同一版 | 读者不能看原始资料、未发布的改动，访客不能进入场内 |
| 平台运营（以后） | P 举报升级 | 先由场内管理者处理，跨场处理另立流程 | 本版没有跨场查看入口 |

权限依据 [R](#evidence)、[M](#evidence)。管理员兼成员时仍按具体动作和参与资格判定。评委标识与赛事指定名单是两件事。

## 机制在哪用

| 组合 | 参与者选择 | 主办方选择 | 验证场景 |
| --- | --- | --- | --- |
| 进场 × 名单 × 表单 | 登录、按要求核验、本人确认预填 | 直进 / 审批 / 仅名单，直通 / 只填资料，名额、截止、暂停、题目 | H、S、F、P |
| 日程 × 时段 × 签到 | 收藏、扫码或请人补签 | 分场、指定工作人员、自动或手动换时段 | H、S、C |
| 活动 × 我的画像 | 从活动里交资料和快填、访谈、补照片，边做边看，确认后才发布 | 不能要求入场前发布，不能代看草稿或代发 | 五场，详见下表 |
| 本人主页 × 图片 × 链接 | 可补充、分享、撤回，下一场沿用。未注册的人只看公开版 | 不能强制公开、复制个人画像或私密需要 | H、C |
| 推荐 × 联系 | 发布后才可刷发现、对话或从队伍找人。看理由、点头像或卡片进完整主页、同意或忽略介绍、反馈 | 可控助手能力，不得查看个人配对 | H、C、F |
| 组队 × 项目 × 比赛 | 申请、交件、投票、打分 | 设截止与评委、发布结果 | H |
| 打卡 × 抽奖 × 广场 | 发图、举报、完成任务、看结果 | 发帖范围、奖池资格、处理、复用 | P |
| 通知 × 结束 × 复盘 | 回原处、提反馈，失去权限后只见说明 | 改日程、导出、查看匿名统计 | 全部 |

<a id="phase-walk"></a>

## 入场后的五段主线

**先看[手机样稿](../design/mockups/event-home.html)，再开[黑客松主页](wireframes/index.html#H/6)。** 邀请仍沿用[报名前的页面](../design/mockups/event-page.html)。未通过时只到邀请、申请或进度。通过后同一张海报留在最上面，点开看完整海报，左上切换活动，右上看通知。下面是五个阶段、一条主线、三个小步骤和一个大按钮。接着是并排的“我的画像”和“活动助手”、主办方已开启的入口（没到时间的写明开放时间）、最近两条通知与全部通知、现在和下一个环节。开场前显示接下来两项，结束后给回顾。电脑把最后两块放在右栏，窄屏按上述顺序读。

**这五段是参加者在场内看到的进度。** 后文“前、到场、中、收尾、后”是试走时切换角色的目录，涵盖建场和散场，不能拿来替代本场 `phases`。H·1 到 H·5 是同一张成员主页的五种状态，H1 到 H10 是办完整场的十段操作。X 只补自定义主页，不增加第六场完整业务试走。

每行均为**要做或要改**的目标。点阶段名进相应样张。验收时先在 390 和 1440 两种宽度按行核对主线、三步和按钮，再对照[同一行号的八类入口显隐、状态和推荐目标](mechanisms.md#slots)。还要逐行查看海报、全部通知、上一个与下一个阶段交界处的环节，并按[开发步骤](plan.md#home-gates)验证。以下是默认未发布状态，报名段发布过就看已有主页，其余主线不强制做画像。

### H · 河岸创作夜 · 林禾

| 试走 | 一条主线 | 三个小步骤 | 主按钮 | 点完怎样算对 |
| --- | --- | --- | --- | --- |
| [H·1 报名](wireframes/index.html#H/6/stage/signup) | 先把你的画像做好 | 报名通过 → 交资料、聊几轮、传照片 → 发布画像，打开推荐 | 去做画像 | 直达资料或上次草稿，原有发布版可直接打开。也能直接看日程、招募 |
| [H·2 组队](wireframes/index.html#H/6/stage/team) | 找到你的队友 | 到场签到 → 加入或创建一支队伍 → 和队友定下方向 | 去组队 | 进入普通组队，没画像也能建队、申请。找队友才引导发布 |
| [H·3 开发](wireframes/index.html#H/6/stage/build) | 做出能演示的原型 | 组好队伍 → 做出能演示的原型 → 16:00 前提交作品 | 提交作品 | 到项目看板，核对本队与 16:00 截止时间，未入队提示先组队 |
| [H·4 路演](wireframes/index.html#H/6/stage/demo) | 看路演，投出你的票 | 提交作品 → 给喜欢的作品投票 → 17:45 看结果 | 去投票 | 只给可投的其他队伍投票。关比赛时改为看作品 |
| [H·5 回顾](wireframes/index.html#H/6/stage/after) | 留住这次认识的人 | 回看作品 → 回应想认识你的人 → 在已连接记录里填写见面反馈 | 处理 2 个请求 | 进收件箱处理原有两份请求，处理完可反馈，不新发介绍 |

### S · 迎新体验课 · 小林

| 试走 | 一条主线 | 三个小步骤 | 主按钮 | 点完怎样算对 |
| --- | --- | --- | --- | --- |
| [S·1 报名](wireframes/index.html#S/5/stage/pre) | 做一份新生画像 | 完成名单核验 → 介绍一件自己做过的事 → 确认发布，认识同学 | 去做画像 | 核验后已在场内。名单字段不进画像 |
| [S·2 报到](wireframes/index.html#S/5/stage/checkin) | 到校签到，领好材料 | 核对上课地点 → 扫现场签到码 → 按颜色领材料 | 去签到 | 到签到台，重复扫码不多记。材料领取不问画像 |
| [S·3 体验](wireframes/index.html#S/5/stage/during) | 跟着老师做完纸模型 | 领齐材料 → 按教室安排完成练习 → 展示模型 | 看课堂安排 | 显示 10:00 甲教室，能看示范，不需要开提交板块 |
| [S·4 收尾](wireframes/index.html#S/5/stage/wrap) | 看展示，核对到场记录 | 完成课堂展示 → 核对本人记录 → 有遗漏请找老师 | 查签到记录 | 只查自己的记录，缺漏可请老师补录 |
| [S·5 回顾](wireframes/index.html#S/5/stage/after) | 给老师留个反馈 | 回看课程 → 说说喜欢的部分 → 提交本次反馈 | 填写反馈 | 选择、修改或跳过反馈，老师只看汇总 |

### C · 田野方法会 · 林禾

| 试走 | 一条主线 | 三个小步骤 | 主按钮 | 点完怎样算对 |
| --- | --- | --- | --- | --- |
| [C·1 报名](wireframes/index.html#C/2/stage/pre) | 做一份参会画像 | 确认参会 → 补上研究方向与经历 → 发布后认识同行 | 去做画像 | 加入即能收藏报告，沿用已发布的林禾主页，不迁移旧场需要 |
| [C·2 签到](wireframes/index.html#C/2/stage/checkin) | 选好要听的场次 | 到达会场 → 收藏一场报告 → 到对应厅签到 | 选场次 | 打开平行报告，收藏不代签，去所选报告厅签到 |
| [C·3 听会](wireframes/index.html#C/2/stage/session) | 收藏报告和讲者资料 | 确认所在分会场 → 打开报告详情并收藏 → 看已授权资料，记下想在茶歇聊的话题 | 查看报告 | 在日程打开报告与已授权资料，允许收藏，无空提问按钮 |
| [C·4 交流](wireframes/index.html#C/2/stage/break) | 约一位同行聊聊 | 选一个话题 → 到中庭交流桌找同好 → 双方愿意再交换联系 | 看交流地点 | 能看中庭桌号。不发布可直接去，点找人才进入推荐 |
| [C·5 回顾](wireframes/index.html#C/2/stage/after) | 带走收藏的会后资料 | 回看收藏 → 打开讲者授权的资料 → 给组织者留个反馈 | 看会后资料 | 按原收藏看讲者授权的资料。撤下的资料不给旧链接 |

### F · 循环材料日 · 江宁

| 试走 | 一条主线 | 三个小步骤 | 主按钮 | 点完怎样算对 |
| --- | --- | --- | --- | --- |
| [F·1 报名](wireframes/index.html#F/5/stage/pre) | 准备一份交流画像 | 确认入场 → 写清能分享的经验 → 确认发布，认识同行 | 去做画像 | 审批或嘉宾直通后进场，本场需要初始私密 |
| [F·2 演讲](wireframes/index.html#F/5/stage/talk) | 挑一场演讲，记下问题 | 完成签到 → 对照议程听分享 → 记下感兴趣的案例 | 查看演讲 | 能看讲者和演讲时间，不开放名单给助手 |
| [F·3 圆桌](wireframes/index.html#F/5/stage/panel) | 带着问题参加圆桌 | 选定主题 → 找到对应桌号 → 交流一个实际难题 | 找圆桌 | 找到 3 号桌。关对话后议题仍可看，找人转发现 |
| [F·4 展区](wireframes/index.html#F/5/stage/expo) | 找到想看的材料样品 | 挑一种样品 → 按展位图找到展台 → 与展示方交流 | 看展位图 | 在广场置顶找到 A3 展位图，只开放发帖给管理者 |
| [F·5 回顾](wireframes/index.html#F/5/stage/after) | 带走公开的案例资料 | 回看演讲 → 打开公开的案例汇总 → 在已连接记录里填写见面反馈 | 查看案例 | 只显示获准公开的案例，继续保留个人联系边界 |

### P · 纸桥同好会 · 小圆

| 试走 | 一条主线 | 三个小步骤 | 主按钮 | 点完怎样算对 |
| --- | --- | --- | --- | --- |
| [P·1 报名](wireframes/index.html#P/2/stage/checkin) | 写下你喜欢的手作 | 确认参加 → 聊聊喜欢的玩法 → 发布后找同好 | 去做画像 | 可看置顶玩法，画像可跳过 |
| [P·2 破冰](wireframes/index.html#P/2/stage/icebreak) | 和身边的新朋友打个招呼 | 到场签到 → 和新朋友互相介绍 → 轮流答题，找个共同点 | 玩破冰问答 | 两人轮流回答同一道题，可看追问、换题、返回。无需先签到或发布画像，不记录回答 |
| [P·3 玩](wireframes/index.html#P/2/stage/group) | 搭座纸桥，完成打卡 | 折好桥面 → 完成承重挑战 → 请现场人员确认 | 去打卡 | 看到承重任务，待确认时不算完成 |
| [P·4 收尾](wireframes/index.html#P/2/stage/free) | 合影，看看谁中奖了 | 完成打卡 → 自愿参加合影 → 查看抽奖资格和奖单 | 看抽奖资格 | 能查奖池资格，缺签到或任务会说明原因。仅主办方抽取 |
| [P·5 回顾](wireframes/index.html#P/2/stage/after) | 去相册看大家的纸桥 | 看奖单 → 回看同好作品 → 打开喜欢的照片，给原帖点赞 | 打开相册 | 相册只收录可见图片。未开相册时回广场看总结 |

### X · 街角散步 · 洛洛

| 试走 | 一条主线 | 三个小步骤 | 主按钮 | 点完怎样算对 |
| --- | --- | --- | --- | --- |
| [X·1 报名](wireframes/index.html#X/0/stage/pre) | 用画像介绍自己 | 确认报名 → 写下感兴趣的街区 → 发布后找同路人 | 去做画像 | 七种现场板块未开启也能完成画像或看公告 |
| [X·2 集合](wireframes/index.html#X/0/stage/checkin) | 到车站找到领队 | 到车站北面 → 对照置顶集合图 → 与领队会合 | 看集合点 | 去广场置顶的集合图，不虚构扫码签到 |
| [X·3 同行](wireframes/index.html#X/0/stage/during) | 按路线找到三处老招牌 | 拿到路线图 → 观察沿街招牌 → 记下最喜欢的一块 | 打开路线图 | 打开路线，能查下一个停靠点 |
| [X·4 分享](wireframes/index.html#X/0/stage/wrap) | 说说今天看到的变化 | 选一处发现 → 写两句观察 → 发给同行伙伴 | 分享观察 | 可以预览并亲自发布观察。无权限则只看公开内容 |
| [X·5 回顾](wireframes/index.html#X/0/stage/after) | 把这次散步串成一张地图 | 回看沿途记录 → 对照大家的发现 → 收藏自己的路线笔记 | 看路线回顾 | 回到置顶的路线笔记，可见范围保持本场 |

学术会议先用现有日程承接听会。把“提问”换为“收藏报告和讲者资料”，因为还没有提问板块，参会者可以带着问题到茶歇交流。若讲者没开放资料，显示报告简介，仍能收藏场次。休闲局第二段直接进双人问答，签到留在小步骤和已开启的独立入口。新生课堂强调名单、报到和课后反馈。论坛突出案例、桌号和展位，不要求嘉宾暴露商业需要。自定义用一次散步演示只开广场时怎样走完五段。

## 五场都试一次没填资料

进入活动只看本人是否已取得资格。注册、登录、报名都保留原邀请。未通过审批不进场。进场后未制作、只快填、仍在访谈、有草稿但首次未发布、已经撤回发布，均按“没有发布画像”处理。首页“活动助手”仍可问日程。想找人或看图表时可以直接去制作或续写，发布后回本场原推荐入口。本人不能使用三个推荐入口，别人也不会收到此人的推荐。已有发布版的人补充草稿时，仍按旧发布版判断。

| 从哪里试 | 不做画像，照常能做什么 | 点推荐会怎样 |
| --- | --- | --- |
| [黑客松](wireframes/index.html#H/6) | 等审批通过后看日程、签到、浏览队伍、入队、交作品、看广场 | 刷卡、在对话里找人、从队伍里找队友时都先引导发布。问路演几点开始无需发布。可跳过介绍继续申请入队 |
| [学院](wireframes/index.html#S/5) | 核验后进活动，直接扫码、补签、听课。名单预填不会发布为画像 | 没有“只刷环节”的例外。仍能在助手里问下一节课的时间 |
| [会议](wireframes/index.html#C/2) | 收藏、接收调场通知、去对应会场。刷新后可从零试 | 茶歇时能问下一场在哪，找人要先发布。若林禾在黑客松发布过，直接沿用，可另写本场需要 |
| [论坛](wireframes/index.html#F/5) | 江宁获批后看议程、签到，嘉宾直通也不强制制作 | 问议程可直接答，找人先引导发布。本场需要默认只用于推荐，改为本场可见须本人操作 |
| [休闲局](wireframes/index.html#P/2) | 直接参加、签到、发图或评论、打卡、抽奖、举报 | 未发布也能问何时抽奖，但不提供推荐内容。只按签到和任务判断奖池资格。可选只写兴趣，确认发布后才看同好 |

## 从制作到分享，再到推荐

用虚构的林禾走一遍，适用于 H3、S4、C2、F3、P2。可从[我的画像](wireframes/index.html#H/6/start)或[未发布的推荐页](wireframes/index.html#H/6/discover)开始。后续操作沿用本次试走的数据，不能靠改网址直接发布。

| 画面 | 谁看见什么，能怎样做 | 验收编号 |
| --- | --- | --- |
| 入场与首页 | **已有 O、W** 有登录分流、活动和找人入口。**要改** 取得资格后直达活动，按[六块顺序](#phase-walk)呈现海报和主线，“我的画像”和“活动助手”并排。没画像仍能用已开普通板块 | U01、U02 |
| 资料和快填 | **已有 Y** 上传能力。**要改** AI 先请本人交简历、作品或链接。**要做** 快填显示名和能提供的帮助，休闲局可只写兴趣，另存本场需要，默认值可一键更改。无资料可从小经历开始 | B19、B20、U03 |
| 边聊边写 | **已有 V、Y** 访谈、事实确认和预览。**要改** 先问“导览图哪部分是你做的”，再问“别人怎么找你一起做事”。修改、拒绝建议时初稿同步变化 | U04、U05 |
| 照片和发布 | **已有 V、Y** 照片与本人发布。**要改** 访谈后选照片放到关于我、经历配图或照片墙，可重试或跳过。切换同场与访客预览，勾选作品和照片受众，逐条核对经历短句，确认才生效 | U06、U07、B21 |
| 完整主页 | **已有 Y** 主页渲染。**要改** 用[现有个人说明书](wireframes/index.html#manual/owner)呈现身份、介绍、能帮什么、能问什么、作品分工和合作方式。手机和电脑都保留左右结构，手机正文可读，无内容的栏目收起 | U08 |
| 导出的图 | **已有 Z** 1280×720 简卡。**要改** 本人可看长图预览，按[手机说明书同版式](wireframes/index.html#manual/poster)保存 PNG，可关闭联系渠道和二维码，任何情况下都不带本场需要 | U09 |
| 别人打开链接 | **已有 Z** 分享地址和公开主页。**要改** 收件人见[名字、简介和预览图](wireframes/index.html#manual/share)，不注册也可读获准公开的正文。撤回后重开只见不可用提示 | U10 |
| 发布后返回 | **已有 T、W** 对话及队伍找人入口。**要做** 发布后回到刚才的发现、对话或队伍，重新检查权限。点头像或整卡进入对方允许看的完整主页，返回保留原条件 | U11、U12、B22–B25 |
| 新场次 | **已有 V** 本人发布版本。**要改** 林禾从“我的画像”切换到会议，直接沿用本人画像，上一场需要不跟来。改草稿不覆盖已发布版，撤回后各场推荐都关闭 | U07、B20、B21 |

## H · 黑客松，先参赛，按需找队友

[试走 H](wireframes/index.html#H) · 林禾会画路线，起初没有画像。乔木有定位作品，已发布并允许推荐。

| 时间 | 角色和可见动作 | 怎样算成了 | 画面与验收编号 |
| --- | --- | --- | --- |
| 前 H1 | 创建者 **已有 E** 填表或用示例起草并预览。**要做** 选黑客松带出板块和时段。**已有 E、I** 本人发布并取海报。 | 预览列明 5 个预设板块和连接，本场另勾选打卡、抽奖，关闭后参加者看不到相应入口，主办方仍能修改，分享后访客看不到管理操作 | [1–3](wireframes/index.html#H/0) · B01、B07 |
| 前 H2 | 访客 **已有 I、M** 扫码注册或登录、申请。管理员 **已有 M** 审批。**要改** 通过后直达本场。**要做** 站内提醒。 | 等待时不读场内资料，通过后不跳访谈，重复点击不多占位 | [4–6](wireframes/index.html#H/3) · B02、B17、B18、U01 |
| 前 H3 | 林禾 **要改** 从活动首页选日程或做画像。**已有 V、Y、Z** 访谈、主页、分享。**要做** [五段主页](#phase-walk)与上表的制作、导出、分享流程。 | 未填直接参赛。快填不解锁推荐。按读者预览，隐私开关生效，确认发布才回推荐 | [7–8](wireframes/index.html#H/6) · B19、B20、B21、U02–U10 |
| 到场 H4 | 工作人员 **已有 K** 开大屏，成员扫码。创建者 **要做** 切到组队。 | 显示已到场和组队目标。重复扫码只有一条记录 | [9–11](wireframes/index.html#H/8) · B09、B10、B18 |
| 中 H5 | 林禾 **要做** 在发现页看互补理由。**已有 T、W** 从队伍进入找人、限定已签到或还没队伍。**要改** 先验双方发布资格。 | 未发布可跳到普通组队。发布后看理由、点头像或卡片进完整主页，私密时只说乔木能帮什么 | [12–13](wireframes/index.html#H/11) · B22、B23、B24、B25、U11、U12 |
| 中 H6 | 林禾 **已有 X** 点想认识，乔木 **要做** 收站内提醒，**已有 X** 选择同意或忽略。 | 等待时无受限联系方式，忽略不开放，接受后仅展示获准的渠道 | [13–15](wireframes/index.html#H/12) · B18、B26、B27 |
| 中 H7 | 队长 **已有 B** 建队，林禾申请，队长同意。**要做** 招募缺口和申请通知。 | 成员出现在队伍里，满员后不再招人，没队时给出建队或申请入口 | [15–16](wireframes/index.html#H/14) · B11、B18 |
| 中 H8 | 队员 **已有 B、U** 交作品、加附件。**要改** 展示项目缺口和失败重试。 | 未完成上传不展示，提交后只有一份团队作品，截止后不能偷改 | [17](wireframes/index.html#H/16) · B12 |
| 收尾 H9 | 普通成员 **已有 J** 投票，指定评委评分，创建者公布。 | 本队不能自评，评分项打全才能交，公布前看不到名次，公布后名次固定 | [18–20](wireframes/index.html#H/17) · B06、B13 |
| 后 H10 | 双方 **要做** 分别反馈有没有聊上、是否有帮助。创建者 **已有 R** 看统计，**要做** 查看去重汇总。 | 同一人重复反馈只算一次，正数不足 5 不显示精确人数，未回应不推断成失败 | [21–22](wireframes/index.html#H/20) · B30、B31 |

## S · 学院，凭名单签到并对账

[试走 S](wireframes/index.html#S) · 班级和学号只为核验与对账，均用虚构值。

| 时间 | 角色和可见动作 | 怎样算成了 | 画面与验收编号 |
| --- | --- | --- | --- |
| 前 S1 | 创建者 **已有 M** 设管理员和工作人员。管理员 **已有 L** 预览名单、核对重复行、发核验码。**要改** 仅名单，**要做** 选填报名题。 | 缺名单不能发布“仅名单”，预览说明核验后直通、名额例外和答案读者 | [1–2](wireframes/index.html#S/0) · B03、B04、B05、B06 |
| 前 S2 | 新生 **已有 L** 用学号加核验码认领并确认资料。**要改** 单学号申请不占住别人的行。 | 错码不泄露资料，可重试或找老师。只有核验成功后才看预填，确认后直接进场，报名答案不自动发布 | [3–6](wireframes/index.html#S/2) · B04、B05、U01 |
| 到场 S3 | 学生干部 **已有 K** 开码。新生扫过期码后换新码。**已有 K** 干部可人工补签。 | 同名时用本次入场核对号区分，补签能查到来源，干部看不到报名答案，重复扫码不重记 | [7–8](wireframes/index.html#S/6) · B10 |
| 中 S4 | 新生 **要改** 直接看日程，若点推荐才提示制作画像。工作人员 **已有 R** 只能做现场动作。 | 学号和班级不转入画像。没发布时没有发现卡片。点管理动作提示联系管理员 | [9](wireframes/index.html#S/8) · B19、B24、U02、U04、U06、U11 |
| 收尾 S5 | 创建者 **已有 E** 结束；管理员 **已有 K** 核对并补录，**已有 R** 导出。**要改** 增加按班级对账。 | 普通扫码关闭，管理员导出能核对班级、是否到场和补签，不能混入私密需要 | [10–11](wireframes/index.html#S/9) · B29、B31、B32 |
| 后 S6 | 新生 **要做** 提意见。老师 **要做** 看汇总。**不做** 自动同步教务系统。 | 人少时隐藏数字，下载结果仅归本场管理者 | [12–13](wireframes/index.html#S/11) · B30、B31 |

## C · 会议，换会场也不错过报告

[试走 C](wireframes/index.html#C) · 两个分会场共用一张日程，签到分别记。

| 时间 | 角色和可见动作 | 怎样算成了 | 画面与验收编号 |
| --- | --- | --- | --- |
| 前 C1 | 管理员 **已有 D、M** 加两个会场的报告、指定已入场的嘉宾。**要做** 套会议预设。 | 日程写明会场和讲者。嘉宾没有管理按钮，未注册嘉宾展示留到后续 | [1](wireframes/index.html#C/0) · B06、B07、B10 |
| 前 C2 | 参会者 **已有 M、D** 加入并收藏。**要改** 林禾可沿用旧画像。管理员 **已有 D、G** 换厅、发公告。**要做** 通知受影响的人。 | 不要求画像也能从通知看新地点。沿用时不带旧场需要。重复事件只通知一次 | [2–5](wireframes/index.html#C/1) · B10、B15、B17、B18、U01、U02、U07、U08、U10 |
| 到场 C3 | 工作人员 **已有 K** 为指定日程开码，讲者作为成员扫码。 | 本场记录与另一会场分开，不能拿甲场的码签到乙场 | [6](wireframes/index.html#C/5) · B10 |
| 中 C4 | 管理员 **要做** 切茶歇。林禾 **要做** 发布后看发现页，点进夏远的主页。**已有 X** 请求认识。 | 不发布可直接继续参会。发布后按时段看人和环节，未开组队不出队伍卡，退出后旧卡不可用 | [7–8](wireframes/index.html#C/6) · B09、B22、B23、B24、B26、U11、U12 |
| 收尾 C5 | 讲者 **已有 D** 收藏报告。**要做** 参会评价。**不做** 首版现场问答。 | 结束后能看已收藏的安排，不能再打卡 | [9–10](wireframes/index.html#C/8) · B10、B29、B30 |
| 后 C6 | 管理员 **已有 R** 分板块看签到，**要做** 看匿名活动评价。 | 汇总表区分人次和人数。同一人签两厅是两人次、一人。收不到个人私下交谈内容 | [11](wireframes/index.html#C/10) · B31 |

## F · 论坛，区分嘉宾直通与普通报名

[试走 F](wireframes/index.html#F) · 需要默认只用于推荐，可由本人修改。

| 时间 | 角色和可见动作 | 怎样算成了 | 画面与验收编号 |
| --- | --- | --- | --- |
| 前 F1 | 创建者 **已有 E、L** 开审批和名单。**要改** 区分直通与只填资料。**已有 A** 有助手能力接口，**要做** 设置页面。 | 预览普通申请和嘉宾两条路径，未勾的能力从对话里也不可用 | [1–2](wireframes/index.html#F/0) · B03、B28 |
| 前 F2 | 嘉宾 **已有 L** 用已验证邮箱直通。普通访客 **已有 M** 提交申请。被拒后改好再申请。 | 切到只填资料时，核验不自动给身份或席位，重新申请要通过普通规则 | [3–4](wireframes/index.html#F/2) · B02、B04、B05、B18 |
| 到场 F3 | 管理员 **已有 M、K** 批准并核对到场。江宁 **要改** 入场后可自选做画像。 | 不填也能签到。需要默认只用于推荐。答案、私密需要和联系方式不出现在成员名册或理由里 | [5–6](wireframes/index.html#F/4) · B06、B10、B20、U01、U02、U03 |
| 中 F4 | 江宁 **已有 T、X** 对话找人，嘉宾能忽略介绍。**要改** 限已发布的人。**要做** 达到积压上限暂停推荐。 | 无画像可跳过。余星的需要为私密时只说他能帮什么，看完整主页也不透露需要。积压达 5 停止分发 | [7](wireframes/index.html#F/6) · B23、B25、B26、B27、U11、U12 |
| 中 F5 | 管理员 **已有 M** 移出违规成员。**要改** 旧的通知和推荐缓存立即重新检查资格。 | 被移出的人重开旧链接只见原因与联系主办方入口，直接放回不恢复原职责。允许重报则由本人按新规则申请，不预占名额 | [8–9](wireframes/index.html#F/7) · B02、B21、B29、U07 |
| 收尾 F6 | 创建者 **已有 E** 结束，**要做** 禁止该场再发新介绍。 | 保留双方已经同意的独立联系，失效链接不再开放活动资料 | [10](wireframes/index.html#F/9) · B29 |
| 后 F7 | 创建者 **要做** 看匿名连接效果。**不做** 导出关系网或私密意向。 | 小样本隐藏，不能下钻到个人配对 | [11](wireframes/index.html#F/10) · B31 |

## P · 休闲局，一个人也能办完

[试走 P](wireframes/index.html#P) · 发起人同时承担管理和现场工作。

| 时间 | 角色和可见动作 | 怎样算成了 | 画面与验收编号 |
| --- | --- | --- | --- |
| 前 P1 | 发起人 **要做** 选轻量预设，**已有 E、I** 填必要信息、发布、分享。 | 不用逐项找打卡、签到和抽奖开关，开奖资格提前可见 | [1](wireframes/index.html#P/0) · B01、B07 |
| 到场 P2 | 小圆 **已有 M、K** 扫码入场，可自行签到。**要改** 直接进入[破冰问答](wireframes/index.html#P/2/stage/icebreak)。 | 签到前后主按钮都能玩问答，签到后从小步骤或签到入口查记录。只有点推荐才引导发布，没画像不影响打卡或奖池资格 | [2–4](wireframes/index.html#P/1) · B02、B10、B19、U01、U02、U05、U08、U09、U11 |
| 中 P3 | 朋友 **已有 G、P** 发桥面作品图到广场、看相册、完成任务。发起人确认。 | 相册能找到已发图片，未确认的任务不算完成 | [5–6](wireframes/index.html#P/4) · B14、B15 |
| 中 P4 | 成员 **要做** 举报不合适的内容，发起人处理。平台运营 **不做** 跨场介入。 | 被撤内容同时从广场或对应队伍、项目入口及发现中消失，举报人得到处理结果 | [7–8](wireframes/index.html#P/6) · B16、B18 |
| 收尾 P5 | 发起人 **已有 P** 按签到和任务资格抽奖、公布。 | 未达标不能进入奖池，奖项空缺给出原因，不重复抽中同一人 | [9–10](wireframes/index.html#P/8) · B14 |
| 后 P6 | 成员 **要做** 提反馈。发起人 **已有 E** 复制活动，**要改** 只继承板块配置和连接。 | 新草稿没有原成员、中奖名单、旧邀请码、日期和报名答案，能改时间再次预览 | [10–12](wireframes/index.html#P/9) · B08、B30 |

<a id="evidence"></a>
## “已有”在哪段代码

以下链接固定在停点 1 的主干版本。阶段 3 的现行入口和核对结果见[两轮走查](../phase-3/walkthrough.md)。括号里是查找用的函数名、路由或操作名。代码存在与实机通过分开记，实测见[进度](../progress.md)。

| 标记 | 能力和依据 |
| --- | --- |
| E | [创建、起草、发布、结束、复制](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/event/src/service.ts)（create / chat / publish / endNow / duplicate），[活动档案](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/event/src/defaults.ts)（buildEventProfile）。现在复制不带板块 |
| I | [公开邀请、海报](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/share/src/service.ts)（publicByCode / replacePoster），[海报弹窗](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/poster-dialog.tsx)，[账号注册](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/identity/src/account/service.ts) |
| M | [成员与职责](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/signup/src/service.ts)（join / admit / setMember / setDuties / leave），[拒绝与移出测试](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/api/test/event-rules.test.ts) |
| R | [权限](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/packages/policy/src/index.ts)（canInEvent / memberCan），[角色测试](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/api/test/event-roles.test.ts)，[统计与导出](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/api/src/reports/index.ts)（/reports/events/:id/export） |
| L | [名单](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/roster/src/service.ts)（preview / import / credentials / claim / approve / confirm），[界面](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/roster-manage.tsx)。仅名单不在主干 |
| D | [日程](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/schedule.ts)（favorite / sessions），[板块配置](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/service.ts)，[配置页面](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/activity-manage.tsx) |
| K | [签到](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/checkin.ts)（code / scan / mark），[签到大屏](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/checkin-screen.tsx)，[结束后的操作限制](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/service.ts)（act） |
| B | [组队](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/team.ts)（create / apply / accept），[项目](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/board.ts)（submit / entries） |
| U | [附件授权与展示](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/service.ts)（writableSlot），[上传界面](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/activity-files.tsx)，[文件检查](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/file/src/inspect.ts) |
| J | [比赛](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/contest.ts)（score / vote / publish，评分看 config.judges） |
| P | [打卡](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/tasks.ts)（complete / mark），[抽奖](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/activity/src/lottery.ts)（draw / void） |
| G | [广场和相册](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/event/src/plaza.ts)（createPost / updatePost / photos），[相册界面](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/album.tsx) |
| O | [登录后分流](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/lib/session.ts)（landingFor）和 [go 页面](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/go.tsx)。当前仍可能把未发布者带去 /chat，不能算已经改完 |
| W | [活动首页](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/event-home.tsx)（/find、/chat）和 [队伍找人](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/event/activity-teams.tsx)。现有入口不能证明三处已有统一拦截 |
| Y | [访谈和发布面板](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/profile-chat.tsx)、[上传卡](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/upload-card.tsx)、[材料与照片](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/use-uploads.ts)、[个人主页](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/src/modules/profile/profile-paper.tsx) |
| Z | [发布页分享地址](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/published.tsx)、[公开页](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/public-profile.tsx)、[当前简卡](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/apps/web/components/flow/save-card.ts)（canvas.width 和 height）。同设计长图与分享预览还须验收 |
| V | [访谈轮次](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/agent/src/index.ts)（turns），[草稿与发布](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/profile/src/service.ts)（propose / confirm / publish），[本人操作](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/profile/src/index.ts) |
| T | [对话找人](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/match/src/tools.ts)（service.find），[召回范围](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/match/src/member-data.ts)（pool），[排序](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/match/src/pipeline.ts)（find） |
| X | [请求、同意、忽略、可见渠道](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/contact/src/index.ts)（/contacts/requests、/contacts/inbox） |
| A | [能力配置](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/assistant/src/index.ts)（/assistants/events/:eventId），[执行前检查](https://github.com/TiMoNavi/jiaoji/blob/23cb11270195bae5bfa54e85af804d94a1b4c01f/services/assistant/src/service.ts)（call / save） |
