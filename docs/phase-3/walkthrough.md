# 停点 3 · 六个身份，两轮走查

2026-12-27　[评审图册和十二段录像](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)　·　[原来的五场故事](../product/scenarios.md)　·　[验收表](../product/plan.md)

从一条邀请开始，到参加者离场、主办方对账为止。第一轮按下面的身份操作，遇到问题记录当时点了什么、哪里走不通。第二轮改完重走，再换身份、关掉入口、重开旧链接。两个视口分别是 Chrome 390×844 和 1440×900。电脑上的活动、管理和编辑有独立分栏，窄屏按操作顺序阅读。

这是开发者扮演角色走查。活动、人物、作品、答案和图片使用虚构资料，活动时间由样例控制。截图和录像在真实页面上操作，多数业务响应来自本机模拟接口。手填发布、账号保存、模型调用和独立服务另行核对。样例里有成功、拒绝和出错三种结果，不能据此推断真实参会者的使用习惯。

## 先看第一次来的参加者

| 我想做什么 | 第一轮卡在哪里 | 调整后怎么复查 | 看现场 |
| --- | --- | --- | --- |
| 从邀请进活动，U01 | 登录交接慢，只剩一行文字。旧入口会丢掉原场 | 登录中有进度和继续按钮。用键盘和自动转交分别检查回跳。获批前只看本人状态，通过后进海报首页。错码、已过期、退出、被移出和换号都有去处 | [注册和登录](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/entry/README.md) · [申请](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/apply/README.md) |
| 一眼看懂现在干什么，U02 | 把没开的板块和已开但没到时间的板块放在一起，容易误以为都在等开放。小屏右边的环节不好找 | 同一张海报下读五段进度、当前主线、三个步骤、主按钮、“我的画像”和“帮我找人”。关掉的入口消失，已开待用的显示时间。手机往下读通知和环节，电脑在右边看。进海报、换场、读全部通知后还能回来 | [手机](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/mobile/README.md) · [电脑](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/desktop/README.md) · [现场](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/attend/README.md) |
| 暂不做画像，U01、U11 | 找人已关和我未发布的提示很像。找人被拦后可能回不到刚才的队伍 | 五种活动都允许合格成员直接参加。按实际开放范围检查签到、日程、组队、作品和广场。分别从发现、对话、队伍找人进入，只有草稿时仍需本人发布。发布后复核资格再回原场。活动问答和找人分开判断 | [发现](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/find/README.md) · [问答](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/ask/README.md) |
| 做自己的说明书，U03–U07 | 跨场恢复时可能沿用旧上下文。取消最后一张照片后还可能选中旧图。只写一句简介的人没有明显的手填路径 | 先放资料，快填后聊三轮，边聊边核对，最后选照片和发布范围。删图、换图、重试、补充后重发和撤回各走一次。用手填路径分别发布江舟和周禾，均未发起会话。换活动沿用发布版，不带上场的“我需要” | [访谈](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/README.md) · [重发](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/handwritten/README.md) · [仅一条兴趣](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/short/README.md) |
| 把主页发给朋友，U08–U10 | 手机上的正文太小，内容少时留大片空位。原简卡和主页两种样子 | 用丰富、长名、无照片和精简资料看本人版及匿名版。少栏目时去掉空目录，沿用原头像素材。直接打开两端下载的 1080 宽 PNG，对照公开版的顺序、图片、末行。检查匿名首个响应、预览图、旧链接与撤回。没有本场需要和联系方式 | [长图原件](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/manual/manual-export-390.png) · [可见范围](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/share/README.md) |
| 读懂推荐再决定，U11、U12 | “帮你看路径草图”没被识别为明确供给。恢复旧对话可能又弹出旧详情。一直停在联系方式页时，授权变化不会及时体现。发送前遇到断网还会误报过期，已写的介绍也找不回来 | 只在已确认的供给中识别承诺。两人需求都公开时写双方能帮什么，私密时只写对方能帮我的部分。点头像、点卡片进入同一完整主页，再试对话和队伍。本人申请、对方确认后才看获准渠道。切回页面和保持页面打开均复核。发送前模拟一次核对中断，收起原卡片，恢复后核对同一人、保留留言，等本人再确认。再模拟撤回，介绍不发出，原资料消失 | [中断与恢复](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/find/README.md) · [见面全过程](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/meeting/README.md) · [联系与反馈](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/mail/README.md) |
| 改名或退出 | 保存地址失败时会重复提交昵称。退出请求没回音时不清楚账号是否仍在 | 本机注册后更改昵称、主页地址，上传并移除一张虚构头像。模拟地址冲突、资料暂不可读与首次退出失败，重试后重新读账号得到 401。另查名单中无画像者的键盘入口和默认头像 | [账号设置](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/account/README.md) · [名单](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/guests/README.md) |

## 再换成五类主办方

### H · 黑客松组织者

- **第一轮**　从空白草稿开始，起草后还要知道谁来发布。手机上长邀请码挤到操作按钮。两份组队板同时有申请时，点通知容易打开另一队。交件后才入队的人也可能给本队作品投票或评分。
- **改完再走**　H1–H4 用模板创建、开板块、本人发布，取海报并解码。待审者和已获批者分别进入，切组队、开发、路演、回顾，核对同一海报下的任务与通知。H5–H8 从队伍缺口找人，进入原队同意申请，核对交件条件、附件和重试。H9–H10 切到指定评委评分，由管理者公布结果。见面反馈进入本场已连接记录，活动意见另算。交件后换成员的自投自评另有服务测试。
- **回看**　[建场](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/host/README.md) · [管理板块和大屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/desk/README.md) · [组队、交件与评分](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/onsite/README.md) · [通知回原处](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/notices/README.md)。录像 01、05、06。

### S · 学院老师

- **第一轮**　同名时靠名字补签容易选错。换时间后的旧签到和这一次不容易分清。导出时要能核对班级，还要防止撤权后读到上一次请求的结果。
- **改完再走**　S1–S2 预览名单、辨别重复、映射班级，分别试只预填、直通、单学号待核和学号加核验码。S3–S4 学生干部查看签到和补签，用本次核对号区分同名。错码、过期、换码与无权管理有各自提示。未发布画像的学生仍能看日程。S5–S6 下载报名和对账表，复查迟到的响应、过期与撤权，收集课堂反馈。浏览器使用虚构 CSV。Excel 的共享字符串、数字和空格位置另有[读取测试](../../apps/api/test/roster-service.test.ts)。
- **回看**　[导入与分工](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/roster/README.md) · [核验与答卷](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/apply/README.md) · [现场工作台](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/desk/README.md) · [核对号与分厅汇总](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/conference/README.md)。

### C · 学术会议组织者

- **第一轮**　同一人走了两个厅，加总各厅会多算一人。调场通知落不到原报告。收藏后也缺少一条能按讲者许可查看资料、又能撤下的路径。
- **改完再走**　C1–C3 设置平行报告，收藏、调场和分别签到。打开第二条日程的变更通知，核对落点。两个同名成员的样例共签三人次，全场去重是两人。C4–C6 切到交流阶段，从原发布版找人。报告获授权后允许本场成员阅读，收藏只记报告。撤销、重新授权、会后重读、再撤下后旧地址均按当前权限判断。下载过的副本无法收回。活动评价在汇总里看。
- **回看**　[两个厅、三份 CSV 与资料撤回](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/conference/README.md) · [调场](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/notices/README.md) · [会后汇总](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/settings/README.md)。页面使用模拟附件，未接真实存储。

### F · 企业论坛组织者

- **第一轮**　被拒的人没法改好答卷再申请。移出后如果只愿意让他重报，直接放回会跳过这层决定。暂停找人后，旧卡片和联系资料也需要重新核实。
- **改完再走**　F1–F3 区分嘉宾名单直通和普通报名。符合条件的本人用原邀请补正，检查只提交一次答卷和一次申请。管理者可直接复核放回，也可只解除限制，让对方按现行规则申请。F4–F7 论坛的“我需要”默认只用于推荐。试开关助手能力、改授权、移出、收回旧卡片。结束后不新发介绍，仍可处理允许的已有请求。主办方看汇总，小样本不展开，不能导出私密需要或配对名单。
- **回看**　[补正和重报](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/apply/README.md) · [助手设置](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/settings/README.md) · [推荐条件](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/find/README.md) · [收件箱](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/mail/README.md)。

### P · 一个人办休闲局

- **第一轮**　破冰时最醒目的按钮原来让人签到，签完变成查记录。看见相册里的纸桥，却找不到让作者知道我喜欢它的地方。
- **改完再走**　P1–P2 选轻量模板，发布后对照未签到、已签到、签到关闭三种状态。破冰主按钮始终打开同一套双人问答，两人轮流答、看追问、换题、返回。它不保存回答，签到开启时仍有独立入口。P3–P4 试打卡待确认、发图、从相册开原帖点赞和取消、举报与处置。P5–P6 核对签到和任务资格、抽取和奖单，活动结束后收反馈、复用设置。新一场不应带入上一场的人员、帖子和成绩。
- **回看**　[双人破冰](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/attend/README.md) · [相册原帖](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/plaza/README.md) · [举报与处理](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/moderate/README.md) · [抽奖](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/onsite/README.md) · [结束与复用](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/settings/README.md)。

## 还要用真人回答的问题

上述两轮能查出明显走不通的步骤。第一次办活动的人能否独立发布、一分钟内能否想好并写下自己的供给、是否愿意分享主页、介绍后有没有聊上且有帮助，仍要请真实参与者试用。录像里的自动输入时间不能回答这些问题。评审时请先看[录屏 03、04 和 05](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)，再按遇到的角色回看对应画面。
