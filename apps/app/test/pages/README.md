# 产品页行为和截图对照

在同一台机器、相同 Chrome 版本、同一套依赖下，先用重构前的版本记一次，再按同样步骤比较。现在 20 页各跑 390×844 和 1440×900。测试用本机的 Next 页面、固定时间、虚构人物与本地接口示例。浏览器只放行本地页面资源，拦截对话和上传相关请求。不需要模型、凭据或运行产品后端。

阶段 3 要检查活动主页、个人说明书、完整流程或录制素材，另见[双端操作说明](phase3/README.md)。

## 运行

在仓库根目录安装既有依赖，使用本机 Chrome。用两个终端执行。终端一把前端的请求指向测试脚本提供的本地接口。不要占用正在运行的用户服务。

```powershell
$env:API_ORIGIN = 'http://127.0.0.1:14771'
$env:SITE_ORIGIN = 'http://127.0.0.1:14772'
$env:APP_PORT = "14772"
$env:SITE_PORT = "14773"
$env:DEVTOOLS_PORT = "14774"
$env:APP_HOST = "127.0.0.1"
$env:JIAOJI_ENABLE_PREVIEW = "0"
pnpm --filter @jiaoji/web dev
```

终端二在代码变更前执行 `record`。换代码后只执行 `compare` 和异常测试。浏览器脚本都要占用 14771，请依次跑。截图只保存在本机仓库外。

**两轮都要用相同的站点地址。** 邀请页海报的二维码包含 `SITE_ORIGIN`。录屏用的示例域名和这里的本机地址会生成不同图案，即使两次看到的活动名称、邀请码和按钮都一样。对照前检查启动前端的终端设置。保留原始差异，核对二维码指向的活动，再用相同地址重跑。

```powershell
node --import tsx apps/app/test/pages/schemas.mjs
node --test --test-concurrency=1 apps/app/test/pages/member-home-contract.mjs
node apps/app/test/pages/run.mjs record ../jiaoji-before
node apps/app/test/pages/run.mjs compare ../jiaoji-before
node apps/app/test/pages/errors.mjs
node apps/app/test/pages/shell.mjs
node apps/app/test/pages/zones.mjs
```

单独看某页可在目录后加 `events,invite 390`。浏览器结果写进 `repeat/`，不覆盖原图。登录跳转页单独记录禁止脚本时的服务端首屏，再在正常浏览器里核对登录目标。`/go` 在会话信息返回前截图，然后放行并断言跳转。

## 怎样知道改坏了

- [actions](actions.mjs) 逐页断言，包括首页进入、政策互链和阅读、注册勾选、登录分流、开始填资料、邀请码、待审批、起草与保存、管理和海报、签到大屏及扫码、三类对话与消息流、收件箱、编辑本人资料、访客说明书。真实点击、网络请求和落点按用例核对。任何页面异常、未登记的接口或断言失败会返回非零。
- [errors](errors.mjs) 每个尺寸另走 14 条。覆盖失效邀请、残缺签到码、注册过期、注册与活动列表失败重试、侧栏输入邀请、公开页失败重试、聊天和报名失败后重试、拒绝介绍，以及首次参加、本人已发布、等待审批和主办方分流。
- [shell](shell.mjs) 在两个宽度验证画布开合、键盘搜索和从当前会话回到历史，窄屏另查抽屉与背景禁用，宽屏另查键盘调宽、鼠标拖动和双击复位。
- [run](run.mjs) 比较可见文字与控件的名称、状态、位置和大小。循环动效和 SVG 定在同一时刻，等海报就绪，并等对话建议短语完全淡入、竖向位置归零。使用同一套浏览器绘制，首选 PNG 完全相同。[像素比较](pixels.mjs)在文件不同时解码全图，任一通道偏差超过 24，或偏差超过 8 的像素多于全图万分之一，就报差异。输出最大通道差和像素数。这个容差只为渐变和边缘渲染的取整差。未遮去页面内容。
- [示例格式](schemas.mjs) 使用当前的接口校验器。对话内容固定，不能用它判断模型质量。未实现全站真实登录、扫码设备、真实发送或存储测试。

## 分站核对

外部只用一个入口。`pnpm --filter @jiaoji/web dev` 默认只启动登录应用 3000 和公开站 3101。开发时显式设 `JIAOJI_ENABLE_PREVIEW=1` 才额外启动预览 3102。上面的端口供浏览器测试独占。阶段 3 的页面检查关闭开发预览。单独验证开发预览时才运行 `previews.mjs`，演示素材需另行确认。

`zones.mjs` 用同一条邀请分别检查访客、待审成员、已入场成员和退出后重新打开。访客和待审者不加载成员主页或工作台脚本。已入场者只看到开启的签到入口，点开能查本人记录，看不到主办方大屏。点击底部“我的”进入个人主页。

[成员主页检查](member-home-contract.mjs)可单独离线运行。现场数据由现有[首页样例](../../../api/test/member-home-samples.ts)按本次入场和本人签到记录组装。浏览器测试仍用原来的 `node` 命令，脚本只在需要成员主页时加载仓库已有的 TypeScript 工具。

按相同的四个地址设置（`API_ORIGIN`、`APP_PORT`、`SITE_PORT` 和 `DEVTOOLS_PORT`），分别执行 `pnpm --filter @jiaoji/site build`、`pnpm --filter @jiaoji/web build` 和 `pnpm --filter @jiaoji/devtools build` 后可运行 `node apps/app/test/pages/routes.mjs` 核对三份正式构建的入口。`SITE_ORIGIN` 始终是对外分享用的地址。

## 正式构建的预览隔离

即使构建和启动时误设 `JIAOJI_ENABLE_PREVIEW=1`，`pnpm --filter @jiaoji/web start` 也只启动两个产品站点。按上一节完成三个构建后，在仓库根目录执行下面的测试。

```powershell
pnpm --filter @jiaoji/web test --maxWorkers=1
node apps/app/test/pages/production.mjs
```

第一条包含开发与正式开关的 7 种组合。第二条先核对路由、转发和构建产物中的样例标记，再在进程内把请求送给正式构建。它不监听端口。测试用访客、模拟成员与模拟管理员的会话头，覆盖 `/dev`、七个页面、媒体与静态资源的 HTML 和组件数据请求。三个站点各 60 次必须全部返回 404，且登录和条款页各返回一次 200。测试核对的是路由在鉴权前已关闭，不连接真实账号服务。升级 Next 后应同步检查测试用的请求与响应适配器。

## 2B 邀请、名单和画像范围

按本文的开发环境启动，以下脚本轮流使用本机的虚构接口。不要在同一个端口并行运行。正式环境不打开预览。

```powershell
node apps/app/test/pages/invite-return.mjs
node apps/app/test/pages/enrollment.mjs
node apps/app/test/pages/manual-claims.mjs
node apps/app/test/pages/interview-files.mjs
node apps/app/test/pages/visibility.mjs
node apps/app/test/pages/match-consent.mjs
node apps/app/test/pages/assistant.mjs
node apps/app/test/pages/reconciliation.mjs
```

分别检查新老账号从邀请回到原场、报名与名单入口、人工核对、访谈资料确认与撤回、发布和导出、被推荐开关、对话切换以及两份 CSV 的实际下载。每项覆盖 390、1440 两宽。发布操作在普通动画和减少动态效果两种偏好下都要通过，检查完整画面、关闭返回和撤回后拒绝旧图下载。默认应用端口为 14772，模拟 API 为 14771。名单专项也支持在独立工作树使用 16773 和 16772。接口用虚构响应，数据库与服务间通信另跑 [真实网关联调](../../../../scripts/e2e/README.md)。

## 画像访谈和发布回跳

沿用上述本机环境，依次运行两条脚本。脚本使用虚构账号、活动和访谈回答，均覆盖 390、1440 两宽。

```powershell
node apps/app/test/pages/interview-event.mjs
node apps/app/test/pages/interview-return.mjs
```

第一条检查通用访谈、切场续聊、已结束活动、换号、重新登录、历史权限和卡片操作。第二条检查从找人、发现、队伍和往届记录进入后，发布能否回到原场，移出活动后能否回到列表。

## 正式构建的访客分享

沿用前面的本机地址和正式构建，先停掉开发模式，用 `pnpm --filter @jiaoji/web start` 启动两个产品站点。另一个终端在根目录执行 `node apps/site/test/share-pages.mjs`。默认 `PAGE_TEST_API_PORT=14771`、`PAGE_TEST_PORT=14772`。调整端口时，构建、启动和测试都要使用同一组地址，`SITE_ORIGIN` 是对外入口。

浏览器和模拟抓取都访问应用端口。它将 `/p/` 转发到公开站，并提供 `/avatars/` 的默认图。只启动公开站会漏掉默认图。脚本分别核对精简、长名字、无照片和丰富版本，检查首个响应、预览图和本人撤回后的再次访问。不调用外部平台。

### 只在进程内检查正式分享页

不需要启动正式站点也可以验证公开站的构建产物。在前面的 `SITE_ORIGIN` 和 `API_ORIGIN` 都仍为本机测试地址、公开站构建完成后，在独立的测试终端执行。

```powershell
$env:NODE_ENV = "production"
node apps/site/test/share-pages.mjs --in-memory
```

该模式只启动本机样例接口。用 Next 的[内存请求](../../../site/test/release-transport.mjs)生成公开页，静态资源从构建目录读取，默认图片来自应用的资源目录。Playwright 仍在两个宽度执行相同的检查。两宽都要明确输出“首次响应、公开阅读、图片授权、发布更新、关闭后重读通过”。此方法不测两站之间的实际转发。要检查转发，按前面的统一入口另外跑一次，不加 `--in-memory`。
