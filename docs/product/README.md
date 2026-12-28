# 交集 · 办好一场活动，带走一份主页，认识合适的人

2026-12-26 · 停点 1 通过 ｜ [五场活动](scenarios.md) · [默认规则](mechanisms.md) · [开发与验收](plan.md) · [20 对互补样例](pairs.md) · [十项批复与补充决定](questions.md)

2026-12-28 · [第三轮修订要求](../reviews/stop-3-round-3.md)更新申请、找人、画像和活动助手。下方线框保留原稿，现行规则见[验收表](plan.md)。

2026-12-27 · [停点 2 通过](../design/10-decisions.md)。活动主页、个人说明书与长图已优先交手机图。现在可看[图册和六条双端录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)、[走查](../phase-3/walkthrough.md)和[停点 3 复核](../phase-3/verification.md)。

交集是给 **100–300 人线下活动**用的软件。主办方可以建活动、收报名、核名单、排日程、签到、组队、收项目、办比赛、打卡、抽奖和管广场。参加者进场就能办事，还能在活动里做一份像设计过的简历一样的个人主页，用它找到此刻最值得认识的人。

**报名通过后，第一屏先看自己的活动。** 左上能切活动，右上看通知，海报用主办方的图和标题。往下看自己走到第几段，这一段有一条建议、三个小步骤和一个大按钮。再往下是并排的“我的画像”和“活动助手”，主办方开启的活动入口，以及最近两条通知、当前和下一个环节。电脑把通知和环节放在任务右侧。

“我的画像”是活动里最主要的板块。“活动助手”既能回答本场问题，也能帮忙找人。**先入场，只有推荐要求发布画像。** 主线是一条建议。没做画像，照样能按活动规则签到、组队、交作品。找人和查看人物图表时可直接去做画像，发布后回到刚才的推荐入口。论坛的私密需要不会出现在任何人的个人说明书里。

## 五场活动和一个自定义示例

同一个主页随活动进展变。点任一行的阶段名看对应状态。手机按[产品方样稿](../design/mockups/event-home.html)排，电脑重排为两栏。[逐段主线与按钮](scenarios.md#phase-walk)和[八类入口的显隐和状态](mechanisms.md#slots)使用同一编号。

| 场次 | 1 | 2 | 3 | 4 | 5 |
| --- | --- | --- | --- | --- | --- |
| [黑客松](wireframes/index.html#H/6) | [报名](wireframes/index.html#H/6/stage/signup) | [组队](wireframes/index.html#H/6/stage/team) | [开发](wireframes/index.html#H/6/stage/build) | [路演](wireframes/index.html#H/6/stage/demo) | [回顾](wireframes/index.html#H/6/stage/after) |
| [学院](wireframes/index.html#S/5) | [报名](wireframes/index.html#S/5/stage/pre) | [报到](wireframes/index.html#S/5/stage/checkin) | [体验](wireframes/index.html#S/5/stage/during) | [收尾](wireframes/index.html#S/5/stage/wrap) | [回顾](wireframes/index.html#S/5/stage/after) |
| [学术会议](wireframes/index.html#C/2) | [报名](wireframes/index.html#C/2/stage/pre) | [签到](wireframes/index.html#C/2/stage/checkin) | [听会](wireframes/index.html#C/2/stage/session) | [交流](wireframes/index.html#C/2/stage/break) | [回顾](wireframes/index.html#C/2/stage/after) |
| [企业论坛](wireframes/index.html#F/5) | [报名](wireframes/index.html#F/5/stage/pre) | [演讲](wireframes/index.html#F/5/stage/talk) | [圆桌](wireframes/index.html#F/5/stage/panel) | [展区](wireframes/index.html#F/5/stage/expo) | [回顾](wireframes/index.html#F/5/stage/after) |
| [休闲局](wireframes/index.html#P/2) | [报名](wireframes/index.html#P/2/stage/checkin) | [破冰](wireframes/index.html#P/2/stage/icebreak) | [玩](wireframes/index.html#P/2/stage/group) | [收尾](wireframes/index.html#P/2/stage/free) | [回顾](wireframes/index.html#P/2/stage/after) |
| [自定义](wireframes/index.html#X/0) | [报名](wireframes/index.html#X/0/stage/pre) | [集合](wireframes/index.html#X/0/stage/checkin) | [同行](wireframes/index.html#X/0/stage/during) | [分享](wireframes/index.html#X/0/stage/wrap) | [回顾](wireframes/index.html#X/0/stage/after) |

开场前提醒做画像，到了组队找队友，开发时找人帮忙，路演时认识作品作者，回顾时处理已收到的请求。论坛、课堂、学术会议和休闲局用自己的话题与进度。日程、签到、组队、作品、投票、打卡、抽奖和广场按此顺序显示。主办方没开的入口不显示。开了但没到时间的，仍能看见开放时间。

## 在河岸创作夜，林禾有两种走法

| 什么时候 | 只来参赛 | 还想找个定位搭档 |
| --- | --- | --- |
| 报名后 | 注册或登录，需审批就等通过，直接进这场活动 | 同样先入场。点活动助手就能问日程，找人时可以去做画像。直接打开推荐页会看见发布引导，可回活动 |
| 开场前和到场时 | 看日程、到点扫码签到、浏览队伍，直接申请入队 | 点“我的画像”。AI 先请她交简历、作品或链接，做一分钟快填，聊几轮，再选照片。初稿随回答变化，改好后由林禾发布 |
| 开发时 | 同队交作品、逛广场、参加路演 | 发布后回到刚才的推荐入口。乔木做过拐角定位，林禾会画路线图。点头像或卡片看他的完整主页，右滑可改好理由再发申请。乔木点一次同意，两人都能看对方为好友开放的联系方式 |
| 离场后 | 看名次、提意见 | 可以保存和主页同设计的清晰长图，或把带名字、简介和预览图的链接发给没注册的人。下次参会沿用画像，需要另填 |

**一份画像，三个用处。** 用[现有个人说明书](wireframes/index.html#manual/owner)呈现。 推荐读本人已确认、已发布且授权的事实，主页按读者展示，图片沿用主页的排版和公开内容，可在预览时去掉联系方式和二维码。空栏目收起，少量内容也能读。未公开的作品、照片、草稿不进访客页和链接预览。“我需要”单独按场保存，普通模板默认本场成员可见，论坛默认只用于推荐，填写时一键切换。本场成员可见的需要可出现在活动内的说明书里。个人主页的公开版和图片均不带本场需要。

未发布的人进不了发现页、对话找人和队伍找人，也不会被推荐。对方把需要设为私密时，只说他能帮你什么。没有互补证据就不编理由。主办方只能看汇总，不能看私下配对或私密需要。

## 怎么判断做成了

| 目标 | 从哪里看 | 不把什么当成功 |
| --- | --- | --- |
| 活动顺利办完 | 先试 30–50 人黑客松，查报名、到场、交件、名次和导出能否对上。另做 300 人验证 | 只建了活动，或只在样例里跑通 |
| 有人愿意分享主页 | 建议在本人预览后自愿回答愿不愿分享，另记成功导出、复制链接、本人确认已分享，分开统计 | 点开预览或保存图片不能证明发了出去。不收集收件人 |
| 有人通过推荐聊上且觉得有帮助 | 只统计本人确认聊过且有帮助的人，按人去重。分母用本场签到人数，没开签到用有效入场人数 | 看卡、同意交换都不算聊过。没回答记未知，人数太少隐藏细项和比例 |

**范围。** 首版只在本场推荐，不跨场分发人脉。不替人发邀请、介绍或公开主页。收费、独立运营后台、短信和微信推送等留待以后。沿用已有访谈、主页和分享能力，先在原有基础上改流程和版式。[代码现状](scenarios.md#evidence)与[产品方已定方向](../design/10-decisions.md)分开看。以上人物、场地、界面示例和分享意愿的测法是**猜的**，等复核。

## 怎样试走

打开本地 [wireframes/index.html](wireframes/index.html)。手机用 390 像素宽，电脑用 1440 像素宽，缩放保持 100%。场景完全离线，可以下载 PNG。所有活动、人物、结果与选择都在浏览器里模拟，刷新重置，不接真实模型，不发消息。

1. 直接进[河岸创作夜](wireframes/index.html#H/6)，点阶段名。看主线和状态一起变，点左上能切场，点完整海报、消息、全部通知和全部环节都能展开。最下面可继续原来的 69 步试走。若要看审批前，从[邀请与申请](wireframes/index.html#H/3)开始。
2. 在[组队阶段](wireframes/index.html#H/6/stage/team)点“帮我找人”，或者点[未发布的推荐页](wireframes/index.html#H/6/discover)。快填，聊两轮，选照片，核对并确认。回到原推荐，看头像和整卡能否打开同一份完整主页。回到本人主页，试改本场需要和切换会议。
3. 不填表也能对照[本人](wireframes/index.html#manual/owner)、[精简](wireframes/index.html#manual/short)、[访客](wireframes/index.html#manual/guest)、[长图](wireframes/index.html#manual/poster)和[链接卡片](wireframes/index.html#manual/share)。这组样张独立于试走身份。林禾的作品只给同场成员看，下载图、公开页与链接预览均不含它。
4. 在[休闲局破冰](wireframes/index.html#P/2/stage/icebreak)点“玩破冰问答”，和新朋友轮流答题、看追问，或换一题。返回后点小步骤“到场签到”，确认签到后回到破冰，主按钮仍能玩。对照[学术会议](wireframes/index.html#C/2/stage/pre)和[街角散步](wireframes/index.html#X/0/stage/pre)，分别只显示三项和一项入口，学术会议签到写明开放时间。
5. 回到[修改对照](wireframes/index.html#review)，复核[七项缺口](plan.md#review-gaps)、[20 对互补样例](pairs.md)和[补充决定](questions.md#visibility)。

GitHub 在线查看 HTML 会显示源码。在含本次更新的仓库本地副本根目录打包当前提交，解压后打开 `docs/product/wireframes/index.html`。保留目录结构，方便直接引用现有样式与图片，不需要切分支。

```bash
git archive --format=zip --output=../jiaoji-phase-3-home.zip HEAD docs/product/wireframes docs/design/mockups/event-home.html packages/blocks/src/amber/amber.css apps/app/public/avatars/default-rect.png apps/app/public/avatars/contact-hi.png apps/app/public/avatars/default-circle.png apps/app/public/avatars/avatar-1.jpg
```

**检查活动主页。** 在装有仓库依赖和 Chrome 的完整副本根目录运行 `node docs/product/check-home.mjs`。[检查脚本](check-home.mjs)用手机和电脑两种宽度对照三十段主线和入口表，再试签到前后的破冰问答和关闭比赛、打卡、抽奖后的路演。全程打开本地文件。

**给接手的人。** [生成脚本](render-manual.mjs)用仓库里的 `AmberPage` 渲染静态结构，人物数据是虚构占位。交互只替换文字、受众和显示栏目。导出复用同一份公开版和样式，额外把现有图片随稿打包，避开本地文件的画布限制。仅在更新模板或窄屏样式时才需要在装好现有依赖和 Chrome 的仓库根目录运行 `node --import tsx docs/product/render-manual.mjs` 更新静态快照，无需修改产品文件。

停点 1 交付的是方案与线框。以上试走只验证虚构场景。真实产品的接入与验证情况见[进度](../progress.md)，最初的修改要求见[第二轮批复](../reviews/stop-1.md)。
