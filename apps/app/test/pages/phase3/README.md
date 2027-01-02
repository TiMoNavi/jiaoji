# 阶段 3 的双端操作

[评审图册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/README.md)已包含截图和可直接播放的文件。查看成果不用运行测试。重验时在仓库根目录按[页面检查](../README.md)准备本机 Chrome、工作区依赖和两个终端。预览开关保持关闭。所有例子都用虚构资料，输出目录放在仓库外。脚本默认各跑 390×844 和 1440×900。不要让几个脚本同时占用 14771。

## 先离线检查样例

```powershell
node --import tsx apps/app/test/pages/schemas.mjs
node --import tsx --test --test-concurrency=1 apps/app/test/pages/member-home-contract.mjs apps/app/test/pages/phase3/*-offline.mjs
node docs/product/check-home.mjs
```

最后一条只测线框图。活动主页和说明书的真实网页另跑下面的脚本。

## 本机页面和虚构接口

终端一使用[页面检查](../README.md)的 14771–14774 四个端口，令 `SITE_ORIGIN` 指向 `http://127.0.0.1:14772`，启动 `pnpm --filter @jiaoji/web dev`。终端二依次执行。每次选一个新的输出目录。

```powershell
$parent = Split-Path -Parent (Get-Location).Path
$review = Join-Path $parent ("review-" + (Get-Date -Format yyyyMMdd-HHmmss))
$env:PAGE_TEST_EXAMPLE = "0"
node --import tsx apps/app/test/pages/phase3/first.mjs "$review/first" both
node --import tsx apps/app/test/pages/phase3/home-actions.mjs "$review/home"
node --import tsx apps/app/test/pages/phase3/keyboard.mjs
node --import tsx apps/app/test/pages/phase3/paper-geometry.mjs
node --import tsx apps/app/test/pages/phase3/paper-variants.mjs
node apps/site/test/share-pages.mjs
```

- [first](first.mjs) 核对同一张海报下五个阶段，另有休闲局问答。用四种说明书对照本人、访客和实际下载文件。可在 `both` 后加 `home` 或 `manual` 单独重跑一半。
- [home-actions](home-actions.mjs) 另核对海报、权限、通知、阶段、反馈和异常。访客脚本检查公开预览、更新、撤回和媒体。
- [keyboard](keyboard.mjs) 以 Tab、回车和 Esc 实际操作海报、时段、问答及公开说明书目录。另加 320、375、600、768、1024 五种屏宽，检测焦点是否被固定栏遮住、菜单收起后是否可接着操作。只抽查实色背景上的主按钮、步骤和一段说明书正文的文字对比度。
- 活动和账号均使用本机样例接口。联调实际审批、核验和权限，另用[网关及独立数据库](../../../../../scripts/e2e/README.md)的 `E2E_INVITATIONS=1`。

## 在本机内存库里实际注册和发布

保留同一组页面地址，先结束占用 14771 的样例脚本。在没有配置数据库和外部服务的独立测试终端启动[本机 API](../../../../api/test/local-server.ts)。本机测试登录会构造虚构身份，只允许在回环地址使用。不要载入生产环境配置。

```powershell
if ($env:DATABASE_URL -or $env:REDIS_URL) { throw "请换用无外部连接的测试终端" }
$env:API_PORT = "14771"
$env:AUTH_PUBLIC_ORIGIN = "http://127.0.0.1:14772"
pnpm --filter @jiaoji/api dev:local
```

回到终端二运行。用完关闭本次启动的 API，再继续别的页面检查。

```powershell
node --import tsx apps/app/test/pages/phase3/hand-entry.mjs "$review/hand" both
node --import tsx apps/app/test/pages/phase3/account-walk.mjs "$review/account" both
```

[hand-entry](hand-entry.mjs) 的两位成员分别只填一句简介和供给、只填一个兴趣，核对后发布，再用未登录窗口阅读。没有 AI 会话。[account-walk](account-walk.mjs) 真实保存头像和资料，退出后再次读取身份。临时不可用、地址占用和首次退出失败是测试注入的响应。

## 分组核对与录屏

为让海报和分享图只显示示例域名，结束当前的页面开发进程，在终端一将 `SITE_ORIGIN` 改成 `https://event.jiaoji.test` 后重新启动相同命令。保留本机 `API_ORIGIN`、端口和 `APP_HOST`。示例域名的访问由[浏览器内转发](local-only.mjs)或录屏专用页面处理，无需改 DNS、系统代理或证书。

终端二用 `$env:PAGE_TEST_EXAMPLE = "1"`，按需替换下表脚本文件名，例如 `node --import tsx apps/app/test/pages/phase3/site-sections.mjs "$review/site" both`。单独指定目录，按顺序运行。`home-actions`、`notice-walk`、`activities` 和 `plaza` 只需要目录，均自动检查两宽。

| 想核对的操作 | 脚本 |
| --- | --- |
| 官网、减少动效、键盘、公开名单 | [site-sections](site-sections.mjs)、[guests-pages](guests-pages.mjs) |
| 手动建场、模板、发布、时段、管理板块 | [create](create.mjs)、[management](management.mjs)、[admin-boards](admin-boards.mjs) |
| 审批、名单、补正与移出后的处理 | [admission](admission.mjs)、[roster-all](roster-all.mjs)、[form-correction](form-correction.mjs)、[allow-reapply](allow-reapply.mjs) |
| 现场、通知、相册、原帖、举报 | [activities](activities.mjs)、[notice-walk](notice-walk.mjs)、[plaza](plaza.mjs)、[moderation-panel](moderation-panel.mjs) |
| 手填核对、可见范围、找人、问答权限、好友申请 | [checklist-all](checklist-all.mjs)、[visibility](visibility.mjs)、[discover](discover.mjs)、[ask-pages](ask-pages.mjs)、[inbox](inbox.mjs) |

[邀请及登录](entrance.mjs)、[讲者资料](handouts-pages.mjs)和[分厅签到](halls-pages.mjs)使用自己的示例处理。终端二把 `PAGE_TEST_EXAMPLE` 还原为 `0`，再按相同的脚本参数执行。

录屏还要能在测试终端调用 `ffmpeg` 和 `ffprobe`。使用下面的参数，输出以实际页面操作采集的无声 H.264 视频。录屏的扫码由程序解码，未调用手机相机。

```powershell
$env:PAGE_TEST_EXAMPLE = "0"
node --import tsx apps/app/test/pages/phase3/scenes/run.mjs "$review/films" all both
```

- [02、05、06](scenes/run.mjs) 使用示例接口与虚构时间，不含模型回答。可把 `all` 换成 `02`、`05` 或 `06`。
- [01 建场](host-movie.mjs)、[03 说明书](manual-movie.mjs)、[04 推荐](meeting-movie.mjs) 需要已授权的模型实测记录。首个参数仍是输出目录。第二个参数分别为仓库外的起草结果 JSON、访谈记录目录、推荐和发布记录目录，第三个为 `both`。输入校验见[起草](host-movie-data.mjs)、[访谈](manual-evidence.mjs)和[选人](meeting-evidence.mjs)。它们只重放核对过的结果，不会发起新的付费请求。原始记录不随代码分发。缺少材料时请注明“未录”，不要用预写台词替代。
- 公共评审分支仅放核对过的画面、录屏和说明。运行目录中的状态文件、原始请求、会话、凭据和个人资料不得一起上传。

## 第四轮的联系栏与助手四问

一定使用独立的虚构测试账号。输出目录和核准后的模型记录都放在仓库外。下面两种走查分开执行，以免本机样例接口与真实测试网关混用。它们不会再调用模型。

1. [联系栏](revision-4/contact-walk.mjs)连接[本机网关联调](../../../../../scripts/e2e/README.md)，用模拟登录和真实发布、报名、申请、同意及解除接口。在专用测试库启动 `E2E_KEEP=1`，前端连接相同网关，另一个终端保留同一组 `E2E_ORIGIN`、`API_ORIGIN` 和端口。浏览器只在起草边界回放[周禾和乔木的核准结果](../../../../../docs/phase-3/revision-4-drafts.md)。`$draftRecord` 是该组含 `mine`、`theirs`、`need`、`message` 的原始对象，或包含该组及其回执核对结果的数组。输入必须通过[原文和摘要检查](revision-4/contact-pair.mjs)。
2. [助手四问](revision-4/assistant-film.mjs)按本页开头的方式用 Next 和本机样例接口，采用测试用的示例域名。将 `$assistantRecord` 设为同一段[木工组](../../../../../docs/phase-3/revision-4-assistant.md)核准的四轮原始记录。需要四人的授权引用、名单、实际推荐的乔然详情、三图、事件及匹配的已复核回答。只有收到过的模型输出能作输入。缺原始记录时可看图册和报告，不用手写答复代替。

```powershell
# 在保留联调进程的终端之外，先跑联系栏
$env:PAGE_TEST_EXAMPLE = "0"
node --import tsx apps/app/test/pages/phase3/revision-4/contact-walk.mjs "$review/contact" "$draftRecord"

# 切回本机样例接口后，另跑助手
$env:PAGE_TEST_EXAMPLE = "1"
node --import tsx apps/app/test/pages/phase3/revision-4/assistant-film.mjs "$review/assistant-four" "$assistantRecord" both film
```

两条命令都走手机和电脑。每条只录手机。助手改用 `preview` 只拍照，不录影。联系栏脚本检查接口和源码未提前返回号码或图片地址、旧版上传和本人主动开放、申请入口、两边的授权与恢复、放大、复制及解锁前后的尺寸和位置。复制检查只在测试页面内存进行，不读取系统剪贴板。时间与限制见[本轮复核](../../../../../docs/phase-3/revision-4.md)。

## 第三轮的好友申请、说明书和活动助手

先看[第 9 节逐项核对](../../../../../docs/phase-3/revision-3.md)和[手机录屏与图册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-3/README.md)。下面先用虚构接口，沿用上面的网页地址。每条命令结束再启动下一条。本机检查可能显示专门用于测试的联系渠道，例如 [visibility](visibility.mjs) 的本人联系方式，整套输出不要直接放到演示分支。

```powershell
$env:PAGE_TEST_EXAMPLE = "0"
node --import tsx apps/app/test/pages/phase3/revision-3/manual-gallery.mjs "$review/paper"
node --import tsx apps/app/test/pages/phase3/revision-3/publish-stories.mjs "$review/publish" both
node --import tsx apps/app/test/pages/phase3/revision-3/publish-identity.mjs both
node --import tsx apps/app/test/pages/phase3/inbox-identity.mjs both both
```

- [完整说明书](revision-3/manual-gallery.mjs)分别量资料多和资料少两份，在 320、390、768、1440 宽核对正文、栏目顺序、左右位置和溢出。小屏纸面 456 宽，大屏用原版 868 宽。同一种纸面才比较每行断句。上面的 [paper-geometry](paper-geometry.mjs) 和 [paper-variants](paper-variants.mjs) 已同步第三轮要求，单击和双击保持不变，系统双指缩放照常。
- [发布](revision-3/publish-stories.mjs)把三条虚构经历分别按勾选、全部原文、起草失败后用原文走完。检查读者看到的卡片、完整画像和重试。发布面板同时留存整屏及实际可见的完整条目。送审时只用虚构人物，不展示账号编号、联系方式或二维码。
- [同版换号](revision-3/publish-identity.mjs)和[收件箱跨页](inbox-identity.mjs)使用同一个隔离浏览器环境中的两页。前者检验旧预览的写入与迟到答复，后者核对复焦、补句、换号和另一页退出。收件箱脚本最后一个参数用 `both` 同时检查默认效果和减少动态效果。模拟登录和接口，不留正文或渠道截图。账号冲突的实际返回码另外由网关联调验证。

在已有获准的虚构实测记录时，用下面的脚本重放。右滑申请的两账号流程另见下文。

```powershell
node --import tsx apps/app/test/pages/phase3/revision-3/paper-story.mjs "$records"
node --import tsx apps/app/test/pages/phase3/revision-3/assistant-film.mjs "$review/assistant" "$assistantRecord" both film
```

[经历在卡片上的排版](revision-3/paper-story.mjs)和下文卡片图册使用同一虚构记录目录。`$assistantRecord` 指向仓库外核准的 `people-r3-assistant-…-approved.json`。按[输入校验](revision-3/assistant-source.mjs)提供当前会话和活动、日程、四份获准的资料、星球名单、人物详情、五轮问题及实际工具事件、按原话复算的三图。缺失材料时只运行离线检查，不拼写模型答复。脚本在未发布时单独问一次日程，再以已发布身份在同一个会话依次查日程、找人、看个人、双方和全场的图表。两宽都点开每项复核，只有手机录制后面五问。把 `film` 改为 `preview` 可以只截屏。不会再次调用模型。

## 此前两轮的记录和沿用的脚本

第二轮当时的要求见[第 9 节逐项核对](../../../../../docs/phase-3/revision-2.md)和[同版画像与卡片](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-2/README.md)。现在按上文的两种纸面分别比较，不再把桌面整页缩进手机。`paper-variants.mjs` 在同一公开页把丰富、精简、长名字和无照片四种画像分别对照，检查字体、行高和断行。另测长图原宽 1080、双击后显示宽度不变、保存按钮可用和本人草稿预览的操作，这两处未做完整的四份画像乘四个宽度对照。

第一轮见[逐项核对](../../../../../docs/phase-3/revision.md)和[新版图册](https://github.com/TiMoNavi/jiaoji/blob/codex/review-phase-3/review/phase-3/revision-1/README.md)。单库、分库各按[网关联调](../../../../../scripts/e2e/README.md)启用 `E2E_STOP3=1`。两场填报、发布、双账号撤回、暂放、同意一次和双方读联系方式都在[这个入口](revision/run.mjs)，只在内存检查私密字段。

**右滑录屏**用同一套本机网关、回环地址和模拟登录。按联调说明加 `E2E_KEEP=1`，待联调通过，在另一个终端设置同一组 `API_ORIGIN`、`E2E_ORIGIN` 和端口。只在全新的专用测试环境中使用，会创建虚构账号、活动和已发布画像。用完在保留服务的终端结束联调。

```powershell
node --import tsx apps/app/test/pages/phase3/revision/pair-movie.mjs "$review/swipe" "$draftRecord"
node --import tsx apps/app/test/pages/phase3/revision/pair-drawer.mjs "$review/drawer"
```

[脚本](revision/pair-film.mjs)使用自带的卡通头像。第一条使用与第四轮联系栏相同的 `$draftRecord`。程序逐字核对周禾、乔木的虚构原话，只回放本次核准的起草结果，实际发送和同意仍走本机网关。第二条命令用另外两对账号，双端核对侧栏中的来信、暂放和撤回。

**第二轮星球录屏**保留单轮找人和过渡检查。第三轮同场五轮改用上面的活动助手。星球脚本使用上文的示例域名、本机 14771 样例接口和已获授权的虚构样例记录。把 `$records` 设为仓库外的记录目录。这个流程和上面的联调分开运行。

```powershell
$env:PAGE_TEST_EXAMPLE = "0"
node --import tsx apps/app/test/pages/phase3/revision/card-gallery.mjs "$review/cards" "$records" both
node --import tsx apps/app/test/pages/phase3/revision/search-movie.mjs "$review/planet" "$records" both both
```

[材料核对](revision/find-materials.mjs)检查推荐依据、人物、云朵问答和两张简卡。最后两个参数各自控制宽度（`390`、`1440`、`both`）和路线（`steps`、`preview`、`film`、`both`）。两宽都执行操作，只有手机的 `film` 生成录像。`steps` 从卡片带话去星球，延迟回复并核对只送出一次、回执前后仍为同一条提问。两条路线都检查首轮招呼、本人原话和第一位头像同时在视野内。另测手机实际横滑和电脑键盘移到第二张。没有已核对的模型记录时，可用 [discover](discover.mjs)、[ask-pages](ask-pages.mjs)、[admission-steps](admission-steps.mjs)、[checklist-all](checklist-all.mjs) 和 [visibility](visibility.mjs) 走查离线样例。录屏脚本不会向模型发起请求。


第二轮沿用至今的 `card-gallery.mjs` 在真实刷卡页逐一量三类虚构人物的文字框。本轮改用产品自带的 `default-rect.png`，第二轮图册保留当时的样稿头像。星球的 `preview` 走完长按、拖动、详情、提问和简卡但不录像。`steps` 还会延迟权限核对、撤回推荐资格、关闭名单和入口，随后用浏览器后退测试过场是否清除。转场按浏览器实际刷新帧检查。遇到页面整体重载、白屏、加载字样或未获准时可发送都会报错。

示例域名只用来展示地址。脚本在浏览器内转交给 127.0.0.1，保留路由切换请求头，只固定虚构日期，不改变动画时钟。记录要放在仓库外，原始对话和事实须与本轮核对过的人物一致。[示例头像](revision/search-portraits.mjs)先核对虚构人物、已发布画像和推荐授权。获准展示时统一使用产品自带的竖幅卡通图。
