# 按手册试加三样东西

2026-12-30，北京时间 · [停点 3B](README.md) · [开发手册](../extending/README.md) · [分工与复核](parallel.md)

先完成五场活动，再由三个未参与改造的新会话分别试做。交给他们的产品资料只有 `docs/extending/`，每人独立从 `246cbf61` 开始。讲者的初稿由另一个只看手册的新会话按复核意见收紧。结果如下。

| 试做 | 加在哪个目录 | 新文件 | 改动的旧文件 | 复核材料 |
| --- | --- | ---: | ---: | --- |
| 失物招领 | `services/activity/src/modules/lost_found/` | 1 | 0 | [补丁](examples/lost.patch) · [设置](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-lost-settings-390.png) · [登记](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-lost-confirm-390.png) |
| 讲者介绍 | `packages/schema/extensions/speaker_intro/` | 2 | 0 | [补丁](examples/speaker.patch) · [预览](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/poster-speaker-390.png) · [原图](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/speaker-original-390.png) |
| 许愿墙 | `services/activity/src/modules/wish_wall/` | 2 | 0 | [补丁](examples/wish.patch) · [授权](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-wish-consent-390.png) · [本人查看](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-wish-personal-390.png) |

补丁是单独保存的试验记录。产品目录没有安装这三种试件，开发者可在临时工作树用 `git apply --check docs/phase-3b/examples/lost.patch` 核对路径。三份均通过同样的应用前检查。装入试件后用 `pnpm extensions:check` 生成目录并检查说明，外部窗口还要按[隔离窗口手册](../extending/window.md)在本机批准该版本，再由主办方逐项批准。

## 失物招领

在虚构活动“星港市集 · 一日造物社”里，主办方从后台添加“拾物站”和“西厅招领”，每处限登 5 件。两个入口都从关闭开始。

1. 在拾物站填认领须知，打开站内通知再立即开放。两位参加者各收到一条活动更新，打开时都通过了资格核对。另一个招领点未勾提醒。
2. 两人分别核对并发布一把伞和一本笔记本。[拾物站已占两个名额](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-lost-owner-390.png)，[另一处仍为空](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-lost-empty-390.png)。从点击发布到读到后台数字变为 1、2 分别为 610、577 毫秒。同步期间未刷新后台。
3. 主办方导出两张 CSV，只见“发现场所”和“物品描述”，逐行核过两件物品。另一张只有表头。参加者请求同一份导出被拒绝，返回 403。
4. 只对本机模拟登录生成的虚构参加者执行注销。接口返回 202，旧登录随后返回 401。原作者的伞从页面、服务返回和导出消失，[另一人的笔记本保留](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-lost-erased-390.png)。首次在页面标题刚出现时立即检查列表失败。复读一致后，另用一个虚构账号再完整走一次，等待列表显示后通过。最后一人主动撤回后两份导出均为空，原表单内容仍锁定，不能改题换义。

## 讲者介绍

从没有组队的个人作品入口添加“讲者投稿”。起草类型和海报样式两处都多了“讲者介绍”。初稿 `9aba90a1` 允许模型建议分享题目和听众问题。独审后，另一位试作者在 `42d407d4` 将这两项也收紧为本人原话。四项现在都要保留原文，沿用共用校验。变动只涉及试件自己的起草说明。复验请使用附件里的 `speaker_intro`。手册中的 `talk_card` 是另一种允许建议的示例。

[选择讲者介绍](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-speaker-draft-390.png) → [核对原话](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-speaker-adopt-390.png) → [填入表单](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-speaker-filled-390.png) → [讲者海报](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/poster-speaker-390.png) → [扫码后另一位参加者看到的详情](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/poster-qr-speaker-390.png)

四项均用虚构本人给出的完整文本通过公共校验。浏览器的起草请求使用这份固定回执，没有向模型付费。题目、听众问题、讲者自述和进展原样填入，保留“还没做完承重测试”。点“填入表单”前后服务端都没有该作品，点“提交作品”才写入。本人同意署名后选用讲者样式，下载 1080 × 1920 PNG。用本机解码器读取二维码，换另一位参加者打开链接，看到同一作品及保留的否定句。二维码只指向当时的本机测试活动。

## 许愿墙

试件仅声明读取和提交本人记录。浏览器使用 `127.0.0.1` 上的主站和 `localhost` 上的独立小站，窗口只开 `allow-scripts`。先试未授权开放，返回 403。等权限面板加载，主办方少选一项仍不能同意，全部勾选后另行保存和开放才成功。

[窗口里的提示](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-wish-frame-390.png) → 在主站核对后提交 → [本人重开](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-wish-personal-390.png) · [另一人重开](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-wish-private-390.png) · [撤权后旧页提交](https://github.com/TiMoNavi/jiaoji/blob/acf329209c5fe5e187aee5777a399e633fde8254/review/phase-3b/evidence/trial-wish-revoked-390.png)

本人可换提示、核对、保存、重读和撤回。主办方与另一位参加者都看不到愿望。主办方撤销授权后，已打开的旧表单提交返回 409，主页不再显示入口。重新授权再打开，旧输入没有写入。另在产品自带的“一句回声”核对了活动名、本人记录及可选昵称。昵称默认不传，主动勾选后才显示，随后能撤回。

| 不允许的读取 | 在说明中申请 | 作为顶层字段或夹在记录里传入 | 浏览器隔离执行结果 |
| --- | --- | --- | --- |
| 联系方式 | 拒绝 | 均拒绝 | 测试程序读取不到 `contacts` |
| 登录信息 | 拒绝 | 均拒绝 | 读取不到 `login` |
| 其他板块的内容 | 拒绝 | 均拒绝 | 读取不到 `other_block` |
| 外部网站 | 拒绝 | 均拒绝 | 无网络能力，测试地址收到 0 次请求 |

**怎样测的**　按[手册](../extending/window.md)逐一核对声明、输入和额外字段，带额外 `url` 字段的输出被拒绝，正文按纯文字显示。另开不带登录的浏览器测试页，沿用试件两项权限和[实际的通信及执行代码](../../scripts/window/bridge.mjs)，只提供一条模拟本人愿望。单独的测试程序读取上表三个字段，并尝试请求保留的 `example.invalid` 测试地址。断言四项均不可用，同时本人愿望可读。没有读取真实账号或联系方式，也未向外站发流量。模拟拒绝测试和实际许愿墙操作分别运行，未给试件添加额外权限。独立浏览器测试程序仅在本机运行。手册第 5 节提供声明、输入及输出检查和浏览器复测步骤。

## 复验范围

- 第一轮浏览器走查使用本机 `0d8628d2`，即阶段分支的 `1271d637` 加上表三份补丁。使用真实本地网关、七个业务进程、后台任务、数据库和模拟登录。记录结束时已结束虚构活动并关闭测试进程。
- 独立小站 5 项、前端记录与窗口 24 项通过。服务测试首次 34 项过 33。只写授权的旧用例没有预期“这是本人的记录”标记，更新为严格检查本人编号、本人标记和空内容，还检查他人的编号、作者和入场标识都不出现。带试件重跑 34 项全部通过。
- 首轮联合验证树 `4db2a45b` 对照产品 `2da5b554`，只有这 5 个新文件，共 256 行。`pnpm extensions:check` 22 项通过。最终公共规则再次离线核过讲者的四项原话。服务和前端的常规检查再用不带试件的产品树执行。
- 2026-12-30 16:21–16:22 在本机 `78c959b7` 复验。相对 `ec30d9e2` 唯一的差异仍为上述 5 个文件、256 行，与首轮联合验证的五个文件逐字一致，`pnpm extensions:check` 27 项通过。重跑失物招领，两个新发布的登记在后台分别用 879、802 毫秒出现。主办方导出的两张表，开始都是空表，登记后分别 2 行和 0 行，一名虚构参加者注销后分别 1 行和 0 行，另一人撤回后又都是空表，题目仍锁定。参加者请求导出均被拒绝。上文“另一处仍为空”和“另一人的笔记本保留”两张图取自这次复验，更新了长问题里“必填”的排版。其余截图保留首轮。
- 三个试件只证明了已有记录、作品、海报和独立窗口机制支持的情况。需要全新计分规则、全新页面交互或新数据权限时，仍要先明确该能力的公共接口并补验证。

## 三份改动原文

以下为三个任务分支各自对起点运行 `git diff --stat` 的原始输出，路径缩写由 Git 产生。试件提交只保留在本机，补丁随停点提交。无需取回本机分支，在阶段分支的临时工作树即可检查这五个文件，再分别核对这三份实际变动。

~~~sh
git apply --stat docs/phase-3b/examples/lost.patch
git apply --stat docs/phase-3b/examples/speaker.patch
git apply --stat docs/phase-3b/examples/wish.patch
~~~

~~~text
git diff --stat 246cbf61 b7435ee2
 .../activity/src/modules/lost_found/block.json     | 67 ++++++++++++++++++++++
 1 file changed, 67 insertions(+)
~~~

~~~text
git diff --stat 246cbf61 42d407d4
 .../schema/extensions/speaker_intro/draft.json     | 50 +++++++++++++
 .../schema/extensions/speaker_intro/poster.json    | 86 ++++++++++++++++++++++
 2 files changed, 136 insertions(+)
~~~

~~~text
git diff --stat 246cbf61 9ead85ad
 services/activity/src/modules/wish_wall/block.json | 40 ++++++++++++++++++++++
 services/activity/src/modules/wish_wall/window.txt | 13 +++++++
 2 files changed, 53 insertions(+)
~~~
