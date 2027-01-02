# 停点 3 第四轮逐项核对

2026-12-29 · [合并请求 #56](https://github.com/TiMoNavi/jiaoji/pull/56) · [产品方第四轮批复](../reviews/stop-3-round-4.md) · [图册和两段新录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/README.md) · [分工、时间和文件数对照](../progress.md)

推荐先看[周禾从乔木的个人主页申请认识](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-4/contact-390.mp4)，再看[林禾在活动助手里找人、看个人图、两人对照和全场人数](https://github.com/TiMoNavi/jiaoji/raw/refs/heads/codex/review-phase-3/review/phase-3/revision-4/assistant-390.mp4)。所有画面使用虚构账号、产品自带卡通头像、保留域和无编码棋格。

## 对应批复第 8 节

| 序号 | 交付 | 核对方法 |
| --- | --- | --- |
| 1 | 合入主线 | 从第三轮 `618b105` 继续，先后合入 `c1f7c39`、`fcf10372` 和 `f9926d8e`。最后一项包含产品方的后台样稿。主分支仍由产品方处理。 |
| 2 | [六种手机状态和两种电脑状态](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/contact.md) | 未登录、不同场、同场未申请、已申请、收到申请、已是好友。电脑补未申请和好友。另看点锁提示、来源、复制、放大、多图与旧图设置。 |
| 3 | [位置和大小](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/layout.md) | 检查标题、头像、二维码、文字行和文字按钮。发起方比较未申请、已申请和同意后，收件方同时比较同意前后的屏幕坐标、纸面坐标与滚动值。320 个坐标与尺寸差值均为 0。手机单图宽约 78.68 像素，头像约 82.11 像素。多张图排在头像下方。 |
| 4 | 两账号、两个入口 | [联系栏走查](../../apps/app/test/pages/phase3/revision-4/contact-walk.mjs)用两个隔离登录身份。在公开主页申请，同意后原位查看，发起人解除。两人在另一场从活动画像重走，改由收件人解除。另测未填需要、纯手写、补一句、跳过不通知、撤回、登录回原页。 |
| 5 | 只返回获准内容 | [网页检查](../../apps/app/test/pages/phase3/revision-4/contact-proof.mjs)、[请求核对](../../apps/app/test/pages/phase3/revision-4/contact-audit.mjs)、[网关联调](../../scripts/e2e/profile-contacts.mjs)分别检查原始页面、渲染内容、双方实际收到的接口结果和图片读取。失去授权时不能再读旧图。不能撤销对方已保存的内容。 |
| 6 | 旧图授权 | [真实迁移文件测试](../../packages/db/test/service-schemas.test.ts)用内存库逐格核对旧表里的字节。浏览器另外用缺少新受众标识的旧上传方式保存。成为好友也不能看，只有本人在面板点“让好友看到”才开放。 |
| 7 | 增加一种二维码只写一条说明 | [种类说明](../../packages/schema/src/contact-methods.ts)、[通用契约](../../packages/schema/test/contact-methods.test.ts)、[按原路由操作新种类](../../apps/api/test/contact-code-extension.test.ts)、[跨入口流程](../../scripts/e2e/profile-contacts.test.mjs)。在测试里加“群二维码”，走原有数据库、授权、界面和取图流程。另以“飞书二维码”在编译器内存验证 7 个工程。两种试验都没新增产品选项。 |
| 8 | 没有新增按名称处理的文件 | 对比 `618b105`，七个板块命中 44 → 44，六种活动类型 12 → 12，去重 54 → 54。补查条件和四个小组件后合并去重 66 → 66。详见[分工和计数](../progress.md)。 |
| 9 | [八对申请原文](revision-4-drafts.md) | 四位有匹配需要的自动选中，另四位没有填，先手选。八个结尾互不相同。原话与需要分别列出，只有本人点击发送才送达。 |
| 10 | [十二问与结论原文](revision-4-assistant.md) | 找人、个人、对照、全场各三问。九张图共 59 行、95 项出处。9 条真实回复直接采用，3 条只去掉没有依据或答非所问的句子。 |
| 11 | [两段手机录屏](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-4/README.md) | 手机 390 × 844，25 帧每秒，静音 H.264。两段分别 36.84 秒、69.80 秒。50 张截图和视频全部 2,666 帧均未识别到二维码。联系操作走本机测试网关，起草回放第一份已核准结果。助手片用真实页面回放四轮真实响应与实际图表，省去模型等待时间。 |
| 12 | [分工](../progress.md)与[费用](revision-4-assistant.md) | 先定接口再并行，写作者不审自己。主代理统一本轮 DeepSeek Flash，用量回执估算 0.375576 元，含无回执预留 2.857248 元，在本轮 3 元上限内。 |
| 13 | 本轮与后续范围 | 按[补充留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8178479037)，本轮做联系列表、动态话题、按依据读图及文件数对照。按[后台样稿留言](https://github.com/TiMoNavi/jiaoji/pull/56#issuecomment-8178975262)，主办方排步骤、独立组装板块、配置 AI 和即时后台只登记。 |
| 14 | 等产品方确认 | 更新原 [#56](https://github.com/TiMoNavi/jiaoji/pull/56) 送审。不新开合并请求。阶段 3B 和阶段 4 都没有启动。 |

## 2026-12-29 的检查结果

- `pnpm check` 串行复核 75 项通过，含 59 项缓存。测试共 4,792 项通过，13 项按服务接入条件跳过。`pnpm db:check` 通过。另有 27 项联调脚本和 31 项离线页面测试通过。
- `pnpm e2e` 单库和分库各通过 49 步以及 6 段 Chrome 浏览器流程。通知用例已核实跳过后重试仍返回原申请，只有本人撤回后才会新建。两种存储方式都试了在联系方式服务停机时仍能打开主页。
- 手机、电脑、权限、申请原文和图册分别由未写对应部分的成员复核。实际测试经过、初次失败及修正见[进度](../progress.md)。

## 怎么看这些结果

- 展示和录屏用本机 Chrome 在指定宽度走查。登录使用本机模拟账号。复制校验采用测试页内存剪贴板，失焦覆盖包含主动发送浏览器焦点事件，未读取系统剪贴板。
- 两个入口都测了好友授权的开启和解除。两边的请求分别核对。模拟登录的 303 跳转由浏览器自动跟随，只核对目标、回到原页的账号和显示权限，未读取该跳转的正文。对浏览器明确取消且没有响应头的重复请求，另检查同一账号、同一地址后续取得的正文。旧版迁移先用原始字节验证，实际测试进程另走真实 PostgreSQL 和 Redis。没有改动既有数据库、任何 Docker 卷、系统与 GitHub 设置。
- 分享版从原来的匿名读取入口打开，不读朋友的文字和图片。保留本人导出时已有的独立选择，没有把联系图片塞进长图。
- 网页回放和真实模型实测分开。第三轮做过的界面保留，当前两段录像只覆盖本轮问题。没有重录历史录像，没有向真实用户发送申请，没有上线。没有做真实会员现场的负载、真实手机系统或第三方正式登录验收。
