# 停点 3 第三轮逐项核对

2026-12-29 · [第三轮批复](../reviews/stop-3-round-3.md) · [合并请求 #56](https://github.com/TiMoNavi/jiaoji/pull/56) · [图册与两段录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/README.md) · [进度、分工和检查](../progress.md)

可以先看[林禾右滑，乔岚点一次同意](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/swipe-390.mp4)，再看[林禾问路演、找投资人、点图看原话](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/assistant-390.mp4)。两段是不同的虚构活动。想看截图，打开[申请和收件箱](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/request.md)、[说明书和卡片](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/profile.md)、[活动助手](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/assistant.md)。

## 对照批复第 9 节

| 序号 | 要核对的事 | 结果与证据 |
| ---: | --- | --- |
| 1 | 合入主线 | `a790b59` 已把 `origin/main` 的 `13af787` 合入 `codex/phase-3`。已核对主线是当前阶段分支的祖先。没有往主线提交或合并。 |
| 2 | 一次同意成为好友 | 本机网关、两个独立登录身份。分别从消息、刷卡点一次同意，双方都可以读到获准的渠道、在手机底栏复制。收件人不用反向申请。另测关闭不发送、补一句、暂放、撤回和重发。[联调入口](../../apps/app/test/pages/phase3/revision/run.mjs) |
| 3 | 五对真实起草和手写回退 | [五对原话、时长和费用](revision-3-drafts.md)均有记录。最后一批 5 条首稿 49 至 61 字，耗时 653 至 925 毫秒。起草失败时另用手写内容实际发出。 |
| 4 | 换说法不漏人 | [45 组对照](revision-3-roster.md)里，三份名单都保留了 45 个目标和 90 个对照。词语只影响先后。另列六种不能出现的具体原因。模型替身收到全部 67 位符合条件的人，星球只显示 24 位。 |
| 5 | 做投资的人 | [第二次实测](revision-3-assistant.md)在同一段对话里找到了只写“天使投资人”的木槿。点简卡进入本人授权的完整画像。 |
| 6 | 四种宽度和原版对照 | 两份资料逐一测量，见下面的字号表。[桌面两版并排](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/desktop-comparison.png)。 |
| 7 | 两种说明书和三种卡片 | [丰富和精简的说明书、三档刷卡、两张长图及勾选面板](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/profile.md)。旧资料无短句时优先取完整首分句。 |
| 8 | 演示资料 | 全部使用虚构人物和自带的卡通头像。检查 57 张截图、2 张导出原图和 2 段录像的 1,981 帧，未发现可解码二维码。好友渠道的值仅在镜头外核对。 |
| 9 | 一段对话先问日程再找人 | 已发布时连续五问。未发布时用单独状态问同一个日程，能得到时间地点，查看人物仍需先发布。[对话和测试边界](revision-3-assistant.md) |
| 10 | 三图能查原话 | [个人](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/assistant/person-390.png)、[双方](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/assistant/pair-390.png)、[全场](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/assistant/event-390.png)分别有 3、7、10 行。两种宽度各点开 20 行，核对原话、作者、出处、实作或自述。个人和双方按不同事实计数，全场按不同的人计数。 |
| 11 | 两段手机录屏 | [申请](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/swipe-390.mp4) 27.72 秒，[活动助手](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/assistant-390.mp4) 51.52 秒。Chrome 手机视口 390 × 844，H.264，每秒 25 帧。逐帧未见整帧白屏。 |
| 12 | 并行分工和费用 | [分工和检查记录](../progress.md)。8 位编写代码或脚本，4 位独立审查。真实调用由主代理统一进行。DeepSeek Flash 含失败和重试 56 次，[本轮约 0.302750 元](revision-3-assistant.md)，累计约 1.231496 元。 |
| 13 | 再次送审 | 沿用 [#56](https://github.com/TiMoNavi/jiaoji/pull/56)。本轮到停点 3 为止，等产品方确认。阶段 3B 和阶段 4 均未开始。 |

## 说明书在手机上能否读清

| 浏览器宽度 | 最终纸面宽度 | 最小正文（像素，四舍五入） | 林禾，资料多 | 知遥，资料少 |
| ---: | ---: | ---: | --- | --- |
| 320 | 320 | 11.23 | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/rich-320.png) | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/simple-320.png) |
| 390 | 390 | 13.68 | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/rich-390.png) | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/simple-390.png) |
| 768 | 704 | 12.98 | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/rich-768.png) | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/simple-768.png) |
| 1440 | 868 | 16.00 | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/rich-1440.png) | [看原图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/simple-1440.png) |

[浏览器测量](../../apps/app/test/pages/phase3/revision-3/manual-gallery.mjs)用未取整的结果判断。小屏从 456 像素纸面适配，大屏用原版 868 像素纸面，电脑正文栏 820 像素。栏目次序、头像与介绍、封面和能力词块的左右关系保持一致，没有横向滚动。资料少时略过空栏。左边旧版对照以 `8c90152` 的组件和样式离线渲染，右边使用新页面，放的是同一份虚构资料。

另用本机内存库注册两类虚构成员，逐条手填、确认、明确勾选允许访客打开，当场发布。手机和电脑分别下载[江舟的散步地图](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/export-stroll.png)与[周禾的兴趣](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-3/paper/export-interest.png)。去掉联系方式和主页码后，文件分别为 1080 × 1931、1080 × 1288，同一个样例两端的下载文件逐字节相同。四次操作各发布一次，均未发起对话，未登录窗口都能打开获准公开的内容。

## 互动和数据的边界

- 右滑只开申请窗。发起人可改字、换说法、关闭或手写。默认每人每场每天可发 20 次，接收方待处理达到 20 条时暂停被推荐，两项可分别调节。撤回不返还当日次数，沿用同一场撤回后默认只能重发一次。跳过不会通知发起人。没有新增私聊。
- 两个窗口即使碰到相同的草稿版本，仍要核对本人。新版页面在提交前后都核对账号，写入时服务也检查预览所属账号。不把账号编号交给起草模型。旧调用方仍可不传预览编号，只有新版请求有这道跨窗核对。每次重发都要重新选择是否允许未登录访客查看。如果上次结果没能确认，同一人、同一版本和相同的公开范围及短句可以复用原请求编号重试。换号或核对失败会收起旧预览。详见 [D117 至 D122](../design/10-decisions.md)。
- 网页样例用虚构账号和本机接口。发布前短句默认不勾选，选 2 条、全部原文、起草失败用原文均走到发布。两个标签同版本换号等 14 项在两种宽度都通过，覆盖旧预览撤下、迟到回包和退出。这个测试没有逐页验收新账号重新打开后的整份资料。
- 申请录像重放真实模型写出的第一对理由，随后实际通过本机网关发送和同意。助手录像重放同一段真实模型答复及工具指令，按修正后的程序重算图表。录像没有保留远端等待时长。单次找人实测 18.731 秒，没有做 100 至 300 人同时使用的压力测试。
- 本轮模型试验直接请求 DeepSeek Flash。身份、取材或日程使用专门的虚构数据。未通过完整 LibreChat 部署重复实测。调整文字和计数后的复核以离线测试和原问答记录为准，没有为每次文字调整重复付费。费用按返回用量和高峰未命中价估算，未核对实际账单。本轮上限 3 元，累计上限 20 元。
- 没有新增年龄条件。广场、访谈交材料和手填的先后顺序、本人管理联系方式、组队和开发及路演各自的排序侧重维持原有安排。[页面走查方法](../../apps/app/test/pages/phase3/README.md)和[网关联调方法](../../scripts/e2e/README.md)分开列出。
