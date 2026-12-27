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
| 手填核对、可见范围、找人、问答权限、交换联系 | [checklist-all](checklist-all.mjs)、[visibility](visibility.mjs)、[discover](discover.mjs)、[ask-pages](ask-pages.mjs)、[inbox](inbox.mjs) |

[邀请及登录](entrance.mjs)、[讲者资料](handouts-pages.mjs)和[分厅签到](halls-pages.mjs)使用自己的示例处理。终端二把 `PAGE_TEST_EXAMPLE` 还原为 `0`，再按相同的脚本参数执行。

录屏还要能在测试终端调用 `ffmpeg` 和 `ffprobe`。使用下面的参数，输出以实际页面操作采集的无声 H.264 视频。录屏的扫码由程序解码，未调用手机相机。

```powershell
$env:PAGE_TEST_EXAMPLE = "0"
node --import tsx apps/app/test/pages/phase3/scenes/run.mjs "$review/films" all both
```

- [02、05、06](scenes/run.mjs) 使用示例接口与虚构时间，不含模型回答。可把 `all` 换成 `02`、`05` 或 `06`。
- [01 建场](host-movie.mjs)、[03 说明书](manual-movie.mjs)、[04 推荐](meeting-movie.mjs) 需要已授权的模型实测记录。首个参数仍是输出目录。第二个参数分别为仓库外的起草结果 JSON、访谈记录目录、推荐和发布记录目录，第三个为 `both`。输入校验见[起草](host-movie-data.mjs)、[访谈](manual-evidence.mjs)和[选人](meeting-evidence.mjs)。它们只重放核对过的结果，不会发起新的付费请求。原始记录不随代码分发。缺少材料时请注明“未录”，不要用预写台词替代。
- 公共评审分支仅放核对过的画面、录屏和说明。运行目录中的状态文件、原始请求、会话、凭据和个人资料不得一起上传。
