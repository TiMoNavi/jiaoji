# 停点 3B · 发布和管理活动

**2027-01-01 修订待确认**　[手机连续录屏](https://github.com/TiMoNavi/jiaoji/blob/4080c29787140977a6158e3d7e863c2e2ef2cbef/review/phase-3b/revision/publish-casual-390.mp4) · [四栏图册](https://github.com/TiMoNavi/jiaoji/blob/4080c29787140977a6158e3d7e863c2e2ef2cbef/review/phase-3b/revision/README.md) · [这次做了什么](revision.md) · [检查和用量](revision-checks.md) · [分工与独审](revision-team.md)

按照 [#57 批复](https://github.com/TiMoNavi/jiaoji/pull/57#issuecomment-8224707208)，发布改为三屏，后台改为四栏。下方保留第一次交付的原图和记录。旧版的“现在”、长页栏目以及文字头像以新版为准。

## 首次交付存档

2026-12-30 · [当时的图册](gallery.md) · [独立图册](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/README.md) · [看用量](ai.md) · [给开发者的手册](../extending/README.md) · [分工和复核](parallel.md)

办聚会可以只设一步，不填时间表。主办方可以先安排好入口，开场时再放出来。组队、交项目和比赛各自可用，篮球赛用队伍记比分，摄影比赛直接收个人作品。比赛可以请评委打分、让观众投票，也可以由主办方录入成绩。参加者照常入场，发布画像后才能用推荐。

| 想先看什么 | 去哪里 |
| --- | --- |
| 看谁到了，现场有几组、几份作品、几票 | [现在和现场](gallery.md#一现在有多少人哪些事正在发生) · [两端等了多久](verification.md#后台更新实测) |
| 加三步，调整顺序，关掉找人或画像 | [步骤和入口](gallery.md#二排步骤换入口) · [双端排顺序](gallery.md#初次开放和手动调序) · [参加者手机](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/latest-ordered-grid-390.png) |
| 现场放路线、收意向、投下期主题、约人一起逛 | [四种通用板块](gallery.md#三用四种通用板块办一场小集) |
| 从签到到中奖、看名次 | [样稿与成品](gallery.md#现场的三个结果画面) |
| 分享团队或项目 | [手机操作、扫码与署名](gallery.md#团队和项目海报) · [团队原图](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/team-original-390.png) · [项目原图](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/project-original-390.png) |
| 看 AI 实际写了什么，怎么限制它读资料 | [三次起草和每笔用量](ai.md) · [逐项开关和主办方总结](gallery.md#四由主办方决定助手能读什么) |
| 验证没参与开发的人能否独立扩展 | [失物招领、讲者介绍、许愿墙](trials.md) · [九类功能的改动成本](verification.md#新增一种内容要改几个旧文件) |

<p>
  <img src="https://raw.githubusercontent.com/TiMoNavi/jiaoji/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/clean-now-390.png" alt="主办方现在看到的现场人数和进度" width="29%">
  <img src="https://raw.githubusercontent.com/TiMoNavi/jiaoji/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/latest-custom-timeline-390.png" alt="主办方安排的活动步骤" width="29%">
  <img src="https://raw.githubusercontent.com/TiMoNavi/jiaoji/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/latest-ordered-grid-390.png" alt="参加者实际看到的本场入口" width="29%">
</p>

## 怎样核对这次交付

[开工要求](../../KICKOFF.md#停点-3b) · [第五轮批复](../reviews/stop-3-round-5.md) · [服务合并补充](../reviews/stop-3-round-5-services.md) · [第四轮的组合要求](../reviews/stop-3-round-4.md)

| 约定 | 做到哪一步 | 证据 |
| --- | --- | --- |
| 先合并服务 | 15 个业务进程合成 7 个。常驻容器从 24 个减为 15 个。原来 9 对互调、13 个进程绕圈，现有两项均为 0 | [同机取样、报名、权限、删除项、代码量及反向调用反例](services.md) · [旧库逐表对照](upgrade.md) |
| 50 人抢最后一个名额 | 只进 1 人。报名途中换入场方式、加必答题、暂停或改名单都按新规则判断。中途失败不留半条 | [真实事务和五次故障](services.md#一次报名怎么走) |
| 一份说明 | 日程、签到、组队、作品、比赛、打卡、抽奖，破冰、反馈、广场、相册，以及图文、问卷、投票、接龙，均按同一约定登记。另含一个主办方总结和一个本机小窗口 | [在册说明](../../services/activity/src/modules) · [检查和生成](../../scripts/extensions) · [公共代码计数](verification.md#公共代码按名字挑功能的地方) |
| 各场各排 | 六份模板都能改。每场 1–12 步，每步 0–5 项。主按钮、找人目标和突出显示的内容都可以分步选。超过 8 个入口收进“更多” | [讲座、摄影比赛、篮球赛、休闲局、两步自定义场](verification.md#五场活动) |
| 看板更新 | 有变化时工作台重读当前账号可以看的数据，断线后提示并补读。报名、签到、建队、入队、交项目、投票均做双端计时 | [实测](verification.md#后台更新实测) |
| 共用海报和 AI 起草 | 三种活动海报样本逐像素一致。团队和项目各自征求署名同意。三种一次性起草都用虚构文本调用过 DeepSeek，标出建议，保留否定和进展，由本人手动提交 | [看图与下载](gallery.md#团队和项目海报) · [实测原话和离线反例](ai.md) |
| 助手走 LibreChat | 所有连续对话或会调用工具的助手经 LibreChat。没有不可用时自动直连的路径。新增权限默认关闭，主办方可以改变授权。声明读取联系方式、别人画像草稿或仅主办方可见的报名答案会被拦下 | [工具清单、拒绝用例及哪些没经真对话](ai.md) |
| 试着扩展 | 三位新作者仅看手册，各加一个文件夹，合计 5 个新文件。独立窗口访问联系方式、登录、别的板块和外站均失败 | [三份补丁、改动原文和实测](trials.md) |
| 独立走查 | 不同时修改同一份文件，按工作分组复核。整仓、数据库、浏览器和容器用本机资源，排队执行 | [谁在什么时间做什么](parallel.md) · [本地检查](verification.md#本地检查) |

## 首次交付的三个选择

2026-12-30 产品方已确认以下三项均选 A。

| 事项 | A · 推荐 | B |
| --- | --- | --- |
| 现场总结的费用 | 默认关闭，只读主办方本次笔记。每次请求预留 0.10 元，每场最多 0.50 元。确认后可复制 | 暂不提供这项可选总结 |
| 本机外部窗口与三个试件 | 保留“一句回声”示例，默认无获准版本。失物招领、讲者介绍、许愿墙只交可复验补丁 | 指定要变成正式内置功能的试件，另行验收 |
| 其余四类扩展 | 先保留画像组件、报名题型、通知和推荐依据的现有能力，阶段 4 后再统一。需兼顾长图兼容、历史答案、收件人授权和撤回 | 指定要提前统一的一类及优先级 |

**还没验证的范围**　本轮没有接真实 LibreChat 对话。上线前仍要用真实助手分别走访谈、找人、问活动。第四轮找人有两次用时约 3 分钟，按批复留到阶段 4。双端截图是浏览器模拟宽度，没有真机或 300 人压力结果。旧库使用虚构数据，启动时间与内存是单机各一次。此次没有申请服务或部署。详细待办见[进度](../progress.md)，技术选择见[决定 D126–D128](../design/10-decisions.md)。
