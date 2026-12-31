# 整套联调

入口、7 个业务服务和 worker 分进程接真实的 Postgres 和 Redis。经网关走注册、建场、报名、并发切换时段、组队、附件、名单、统计、画像、交换联系方式、助手权限和注销等流程，最后停掉联系方式服务检查降级。运行入口是 [run.mjs](run.mjs)，从 [scenario.mjs](scenario.mjs) 查看每一步请求和断言。[时段检查](phases.mjs)用同一个修订号同时提交两次，只有一次成功，成员只读。

登录用 `mock-oidc.mjs`：不验密码的假登录服务，只监听回环地址，**不能用于任何对外的环境**。

```bash
E2E_DATABASE_URL=postgres://用户:密码@localhost:5432/jiaoji_e2e E2E_REDIS_URL=redis://localhost:6379/9 pnpm e2e
```

请用专门的测试实例。先建好空的起始库，名字须含 `e2e`，Postgres 需有 citext 和 vector 扩展，Redis 也要使用独立测试库。脚本会跑迁移、建角色、设置 7 个服务测试账号并模拟注销，登录角色作用于整个实例。加 `E2E_SPLIT_DATABASES=1` 时还需要创建分库的权限，分别给各进程跑迁移，同组模块连接同一个库。两次测试使用不同的起始库和 Redis 库。

## 合并后的入场、权限和原库升级

合并专项使用新建的独立本机 PostgreSQL 实例和 Redis 测试库。已有交集角色、库有业务内容、地址不属于本机或没有明确指定数据库端口时会拒绝。Redis 用 `redis://127.0.0.1:端口/9` 这样的本机地址，须显式指定非零库号，不带查询参数。脚本会在迁移前只读检查库是否为空。并发验证需要同时保留至少 50 条数据库连接。`E2E_MERGE=1 pnpm e2e` 会先检查找人账号的权限，再验证 50 人争最后一个名额、主办方中途变更和失败回滚，随后跑原来的联调。只使用本次创建的虚构人物。

另外用一个专门、空白、名称包含 e2e 的回环测试库运行 `E2E_MERGE_UPGRADE=1 pnpm e2e`，只做从合并前版本到现在的逐表核对和重复升级。不会连接真实业务库、删除旧库或清空数据。每个迁移单元独立提交。若中途失败，已提交的测试库会保留，换新实例复验。旧的进场方式升级检查仍独立保留。

## 发布、名额和通知

先用 `node --test --test-concurrency=1 scripts/e2e/organizer-offline.test.mjs` 跑内存服务，检查六类七份模板、旧请求、报名题、名单和板块可见范围。无需外部服务，不能代替并发实测。

- 用上文的 `E2E_MERGE=1`。先关候补核对最后一席，再默认开启候补，让 50 个不同账号同时报名。核对入场 1 人、49 人排队、故障回滚、重复退出只补 1 人且只通知一次。再核对改期、改地点、同时修改、审核撤销、取消和导出。见[队列检查](merge/registration-waitlist.mjs)与[修改检查](merge/registration-changes.mjs)。
- 用另一套空白测试实例执行 `E2E_MERGE=1 E2E_SPLIT_DATABASES=1 pnpm e2e` 复查。核对六种旧场次的保留和管理请在另一套单库测试实例中单独用 `E2E_MERGE_UPGRADE=1`，见[升级核对](merge/upgrade-queue.mjs)。新模板发布成功不能替代历史场次升级。

## 现场和推荐走哪些步骤

- [现场](onsite.mjs)和[站内通知](inbox.mjs)走两个会场、签到、任务、补抽和九类通知。
- [画像与需要](profile-needs.mjs)用虚构成员检查草稿、发布、跨场复用、本场需要、撤回和照片处理状态。
- [活动主页](member-home.mjs)核对未通过审批、入场、发布到退场的变化。另验三种反馈和两份导出。
- [五场活动](extensions/five-events.mjs)走讲座、个人摄影比赛、篮球赛、找搭子的休闲局和自定义活动。每场从创建到结束，核实当场需要的板块、成员和主办方权限。之后另建两场，检查切换参赛来源和按打卡记录抽奖。所有场次都用虚构账号，只在独立联调环境运行。
- [发现与队伍](discovery.mjs)用 22 个虚构账号检查私密需要、无共同用词时的推荐、队伍缺口、活动切段、好友申请和 20 条积压上限。独立起草不配置模型密钥，验证权限、失败后仍能手写发送及单次同意后的双向可见范围。

## Windows 和 Linux

使用项目要求的 Node 版本，安装完工作区依赖后直接运行 `pnpm db:check` 和 `pnpm e2e`。前者检查各服务的表结构和迁移是否一致，不连接数据库，缺少迁移时会生成文件并报错。后者需要提前设置上面的两个测试地址。在 PowerShell 里把地址设到当前进程的 `$env:E2E_DATABASE_URL` 和 `$env:E2E_REDIS_URL`，再运行同样的命令。不要把数据库口令写进脚本或命令历史。

- 先确保[端口](ports.mjs)空闲。如果本机的动态端口与联调重叠，可设 `E2E_PORT_BASE=19400`。服务按原编号间距整体平移，含网关（基准加 200）和模拟登录（加 400）。接前端时也把 `API_ORIGIN` 的端口改成新的网关端口，运行浏览器检查时两个终端用同一基准。账号和活动还可分别用 `TEST_IDENTITY_PORT`、`TEST_EVENT_PORT` 指定。旧的 `TEST_ONBOARDING_PORT`、`TEST_NOTIFY_PORT` 仍可给相应宿主设端口。
- 脚本用当前 Node 和工作区自己的 tsx 启动服务，无需额外的 `NODE_OPTIONS`。Windows 隐藏子进程窗口，退出时仅停止本轮启动的进程。Linux 仍按本轮创建的独立进程组停止。
- 可以先跑 `node --test --test-concurrency=1 scripts/e2e/launch.test.mjs`。这组检查核对启动参数，并用不监听端口的 TypeScript 假进程验证路径和退出。它不连接数据库或 Redis。

## 活动到期和故障恢复

加 `E2E_RETENTION=1` 后，在注销之前额外验证三个步骤。先在两小时后结束的活动里等[导出提醒](inbox-checks.mjs)，核对管理者只收到一份且可打开，普通成员看不到也打不开。另两场核对九类业务通知的活动结束时间设在两天后，避免混入导出提醒。随后只调整本轮建立的两场虚构活动的起止时间，在专用测试库中造两份历史对话。名单、介绍、需要和评价都走前述真实接口。先经网关确认已过期的需要和名单不可读，再用原配置重启联调自己启动的对话、联系、活动板块和推荐服务，验证实际清理、匿名汇总、独立联系、个人画像和另一场数据。检查脚本可在专用测试库分别核对每个服务的落库结果。没有调整主机时钟，不需要真实用户或付费模型。

## 名单的旧库升级

`pnpm e2e` 的正常路径从空库开始。用两个新的空环境另跑下面两轮，分库的每个目标也必须为空。升级测试检查本机回环地址、明确端口、库名含 `e2e`、没有附加查询参数和已有业务数据。每轮使用单独的测试 Redis 库。使用支持向量的 PostgreSQL。

```bash
E2E_ENROLLMENT_UPGRADE=1 pnpm e2e
E2E_ENROLLMENT_UPGRADE=1 E2E_SPLIT_DATABASES=1 pnpm e2e
```

只用原迁移器，先对活动执行至 0006、名单执行至 0000，填入虚构的两种旧活动、邀请码和已认领/未认领记录，再执行正式迁移两遍。检查直通默认、旧引用和约束后，仍须经网关跑报名矩阵、并发最后一席和注销。入口见 [database.mjs](database.mjs)，矩阵见 [enrollment.mjs](enrollment.mjs)。可用 `node --test --test-concurrency=1 scripts/e2e/enrollment-upgrade.test.mjs` 在内存里验证保护条件和迁移顺序。

## 浏览器检查真实邀请链路

使用本机 Chrome 和前面的专用测试库。第一个终端启动页面，第二个终端在设置好测试库地址后执行联调。模拟登录只创建虚构账号，浏览器检查 390 和 1440 两种宽度。前端和网关须严格使用下列本机地址。

```sh
API_ORIGIN=http://127.0.0.1:14200 SITE_ORIGIN=http://127.0.0.1:14772 APP_HOST=127.0.0.1 APP_PORT=14772 SITE_PORT=14773 DEVTOOLS_PORT=14774 pnpm --filter @jiaoji/web dev
E2E_INVITATIONS=1 E2E_ORIGIN=http://127.0.0.1:14772 API_ORIGIN=http://127.0.0.1:14200 pnpm e2e
```

浏览器跑在停机检查之前，覆盖邀请注册、待批隔离、获批入场、原账号重登与名单核验。网关和后台进程会随联调退出。页面另在第一个终端用 Ctrl+C 关闭。

## 停点 3 修订的双账号检查

使用上面相同的本机地址、前端和新建的联调测试库。将第二条命令里的 `E2E_INVITATIONS=1` 替换成 `E2E_STOP3=1`，也可以两项一起启用。Chrome 会在 390 和 1440 两种宽度分别注册主办方和三名虚构来宾，完成两场问卷、画像确认与发布、刷卡、关闭申请窗、发送后撤回和暂放。右滑打开申请窗，写好理由后点“发送申请”才送达。用两对尚未成为好友的账号分别核对消息和刷卡两个入口，收件人看到原理由，点一次“同意”就成为好友。程序会核对本人答卷与双方获准查看的联系方式，不保存屏幕内容。使用模拟登录和手填画像，不需要付费模型。

另录第四轮手机演示时，以 `E2E_KEEP=1` 保留全新的测试网关。使用相同的回环地址和端口，从仓库根目录执行下列命令。把两个占位符换成本机路径。

```sh
node --import tsx apps/app/test/pages/phase3/revision-4/contact-walk.mjs <仓库外输出目录> <已核准的第一对真实申请结果.json>
```

[联系栏走查](../../apps/app/test/pages/phase3/revision-4/contact-walk.mjs)从个人主页和活动内完整画像各走一遍。独立创建两位虚构来宾、主办方和场外观察者。回放用的申请理由与双方授权原话见[第一对虚构人物](../../docs/phase-3/revision-4-drafts.md)。只回放这条起草结果，发送、同意、解除和权限复核仍由本机网关完成。文字用保留域，图片是无编码的棋格示意。示例数据和录屏细节见[页面脚本说明](../../apps/app/test/pages/phase3/README.md)。常规 `E2E_STOP3=1` 不会录制该片。

`pnpm e2e` 的[联系权限用例](profile-contacts.mjs)涵盖两入口、旧客户端、同场及好友受众、解除后的旧地址和注销。另用隔离进程，在加载共享说明时只增加一种虚构二维码，按同一份路由和数据表测通。运行 `node --test --test-concurrency=1 scripts/e2e/profile-contacts.test.mjs scripts/e2e/discovery.test.mjs` 同时复核申请话题与无可用模型时的手写路径。

## 接前端手动看

加 `E2E_KEEP=1`，跑完后保留服务并跳过最后的联系方式停机步骤。另开终端。

```bash
API_ORIGIN=http://127.0.0.1:14200 pnpm --filter @jiaoji/web dev
```

打开 <http://localhost:3000/api/auth/login?return_to=/events>，点一个测试用户登录。
链接后加 `&login_hint=名字` 可以直接以新用户进入注册页。

## 覆盖不到的

模拟登录不启动真实 Logto。离线验收不调用真实对话、LibreChat 或付费模型，不测上传文件的字节和解析效果。画像会实际发布、分享和撤回，未在社交软件里验证分享预览。容器启动另外运行 [smoke-compose.sh](../smoke-compose.sh)。
