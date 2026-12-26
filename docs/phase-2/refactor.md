# 2A 行为对照和风险

本表对照的是阶段 1 通过时的版本 `e36b0c4`。2B 的功能变化另验。图像只在本机对照，仓库只收脚本和虚构例子。

| 步骤 | 改了什么和原因 | 风险 | 如何判断 |
| --- | --- | --- | --- |
| A1 | 在拆分前为 [19 个旧页面](../../apps/app/test/pages/README.md) 固定数据、时钟、操作与画面 | 低 | 同版先记后比，两尺寸 38 组均通过，另 22 条异常与分流通过。接口用示例，实际服务另做联调 |
| A2 | 给 14 个服务各自的测试入口，原处只留需要联调或核对整站装配的项目 | 中 | 同一批 13 个文件、68 条名称和结果逐一相等。另加 17 条，分别运行各服务和公共包 |
| A3 | 产品 11 处和实验台 1 处的网络调用改走 [api-client](../../packages/api-client/src/index.ts)，原 api 入口和错误类型仍能使用 | 高 | 前端迁移前后 18 条均通过，另有 6 条检查匿名预览与带身份访问分离、介绍、附件、海报、预览失败。38 组页面与 22 条异常通过 |
| A4 | 把 app-shell 的对话、历史、画布、表单和文件操作分开，保留原来的 56 个导出。移走 6 个备用组件、删掉下列 14 个未用文件 | 高 | 38 组页面、22 条异常、两种宽度的历史与抽屉操作、24 条前端单测通过。205 个公式在不同输入下的 20,090 项观测逐一相同 |
| A4 续 | 把对话里的消息和界面指令分开处理，历史、头像和侧栏导航各自维护 | 中 | 同一套 24 条前端单测、两宽度 38 组画面、22 条异常与历史操作均通过 |
| A5 | 拆成公开站、登录应用与独立开发预览，保持原入口；由应用装配六个功能包，外观和会话共用 web-kit | 高 | 三站各自构建，路由逐一核对 5 + 14 + 7。开发模式 19 页双尺寸、22 条异常、两组侧栏、两组进出活动和预览操作通过。正式禁用预览另在 R07 验证 |
| A6 画像 | 分开访谈、证据核验、逐项写入、本人操作、冻结发布、旧版读取和权限裁剪，原 service 入口保留 | 高 | 对照原 25 条同名同结果，再用同一组 5 条新测试跑两版。7 个导出和 18 个方法类型双向兼容。整个服务源码 329 个函数无超长 |
| A6 检查 | 修复 Windows 下从 compose 读段落时报错，递归检查挪到子目录的服务代码 | 低 | 原 26 条恢复通过，另用同份内容对照两种换行，27 条全过。未改运行配置 |
| A6 活动 | 活动与广场各自保留入口，拆开日程、报名后活动、比赛、队伍、帖子、图片与工具的读写 | 高 | 原有 11 组 99 条同名同结果，两个服务自身 4 条通过。三个入口 44 项类型双向相容，653 个函数无超长 |
| A6 报名 | 做名单列映射、重复判断、认领、报名、审批和名单可见范围的分工，保留每一步的顺序和事务 | 高 | 4 个入口 45 项类型双向相容。服务自测 3 条，联调 10 组 197 通过、13 条件跳过，和原版本逐条一致 |
| A6 资料和推荐 | 拆开链接、解析、撤回、候选、判断、呈现、会话和提问，保持数据库事务、模型请求与失败重试 | 高 | 16 个入口的类型检查相容，两版服务自测 37 通过、2 条件跳过。联调 9 组 65 条同名同结果。两服务共 563 个函数无超长 |

## 统计范围

只数 apps、packages、services 下手写的运行时代码，排除测试、依赖、输出目录和生成物。文件按物理行计，函数按 TypeScript 语法树中的起止行计。表中包含第三方整块组件，另列自有代码，避免因移动目录让数字虚降。

| 版本 | 最大文件 | 超过 400 行的文件 | 超过 40 行的函数 | 跨功能引用 | 客户端以外直接请求文件 | 测试 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 拆分前 | app-shell.tsx 9,683 行 | 43（自有 30） | 436（自有 395） | 7 | 12（产品 11、开发 1） | 944 通过、13 条件跳过 |

## 原 apps/api/test 的去向

在根目录用 `pnpm --filter @jiaoji/名称 test` 单独复查。原件按文件原样搬迁，文件名下表省略 `.test.ts`。用 Vitest 的 JSON 报告，将文件名、每一条完整用例名（含分组）和结果排序后逐项比较，Redis 用独立测试库。

| 所在目录 | 原文件和通过数 |
| --- | --- |
| services/agent/test | agent-event-question 7、agent-output 3、ui-tools 3 |
| services/identity/test | identity 7、identity-service 1 |
| services/match/test | match 24、match-exposure 2、present 6、recall 5 |
| services/material/test | photo-describer 2 |
| packages/server/test | app 3、readiness 2、storage 3 |

其余 31 份检查多服务协作、权限或整站装配。例子包括名单与报名的同步、跨服务删除、迁移、进程装配和依赖边界。各自仍在原测试入口中执行。其他 10 个服务各增加一个独立测试文件，覆盖文案与截止、助手说明、联系方式读回、活动起草、附件、初步资料、画像原话、名单解析、邀请与报名。

## 请求范围

浏览器和服务端页面都使用同一个工作区包。保留原接口参数、错误提示、超时和重试行为。POST 对话流仍按原编码逐块解析，中断后由用户重试。资料直传保留进度，传输超时只撤回本次未完成记录，项目附件依旧在上传成功后才通知检查。共享接口类型来自 schema，尚未声明的旧接口仍用原有返回形状，后续补能力时逐个补齐。没有添加第三方依赖。

## 分站和入口

- `apps/app` 保留 `@jiaoji/web` 和原入口，一条 `pnpm --filter @jiaoji/web dev` 同时启动三站。公开站在 3101，预览在 3102，避开登录服务 3001、3002。只需从应用入口 3000 访问。`SITE_ORIGIN` 用于分享，`SITE_SERVICE_ORIGIN` 和 `PREVIEW_SERVICE_ORIGIN` 用于内部转发。独立应用用 `dev:app`、`start:app`。
- 路由与资源同源，各站的静态资源使用单独前缀。公开活动先由服务端读取允许的字段。确认已入场才加载工作台。[同一地址进出测试](../../apps/app/test/pages/zones.mjs)核对公开页无侧栏脚本、带会话能用现场和个人主页、退出后不残留工作台。
- `packages/features` 中的 event、activities、profile、discovery、inbox、contacts 各有依赖清单。活动页的现场和管理内容、收件箱的交换操作由上层接入。通用会话、头像、已发布画像渲染和工作台移到 `packages/web-kit`。公共图片原样移入 `apps/app/public`，保持地址、文件内容不变。所有功能仍使用既有依赖，锁文件第三方版本段未变。
- [运行说明](../../apps/app/test/pages/README.md)列出虚构数据脚本和路由清单检查。首次编译页面最多等 90 秒，点击仍按 12 秒。生产构建通过，浏览器走开发进程，直接启动正式版本的命令被自动审批拦截。

## 删除清单

- A6 核心服务拆分前列入。`apps/api/src/me/index.ts` 私有 `imageType` 与 `packages/server/src/image.ts` 的导出实现相同。删除本地副本，共用现有函数，保留文件格式识别与错误处理。

仅移除未指向任何旧页面、开发页或框架入口的文件和模板中的示例数据。单纯换位置的内容单列去向。

### A4 入口核对及处理清单

按 `253e8b7` 的 apps/web，从 app 目录所有页面、布局及框架入口共 31 个开始，递归查找静态导入、导出、动态 import、require 和样式引用，按真实相对路径和 @ 别名解析。218 份文件中 20 份没有页面路径，未解析的本地引用 0 处。下表的引用者也都不在页面路径上。先列去向，再做变更。

| apps/web 下的文件 | 仅有的引用者 | 处理 |
| --- | --- | --- |
| `components/aui/avatar-clean.tsx` | 无 | 整份移到 packages/ui/vendor/aui，保留原文 |
| `components/aui/blur-crossfade.tsx` | 无 | 整份移到 packages/ui/vendor/aui，保留原文 |
| `components/aui/switch-clean.tsx` | 无 | 整份移到 packages/ui/vendor/aui，保留原文 |
| `components/aui/text-area-clean.tsx` | 无 | 整份移到 packages/ui/vendor/aui，保留原文 |
| `components/aui/thinking-state-clean.tsx` | 无 | 整份移到 packages/ui/vendor/aui，保留原文 |
| `components/aui/tilt-card.tsx` | 无 | 整份移到 packages/ui/vendor/aui，保留原文 |
| `components/flow/answer.tsx` | `people-cycle.tsx`、`person-pick.tsx`、`replies.ts` | 移除未使用的原型 |
| `components/flow/people-cycle.tsx` | `answer.tsx` | 移除未使用的原型 |
| `components/flow/person-pick.tsx` | `answer.tsx` | 移除未使用的原型 |
| `components/flow/profile-view.tsx` | 无 | 移除未使用的原型 |
| `components/flow/replies.ts` | `person-pick.tsx` | 移除未使用的原型 |
| `components/motion-primitives.tsx` | 无 | 移除未使用的组件 |
| `components/ui/accordion.tsx` | 无 | 移除未使用的组件 |
| `components/ui/checkbox.tsx` | 无 | 移除未使用的组件 |
| `components/ui/label.tsx` | 无 | 移除未使用的组件 |
| `components/ui/navigation-menu.tsx` | 无 | 移除未使用的组件 |
| `components/ui/separator.tsx` | 无 | 移除未使用的组件 |
| `components/ui/tabs.tsx` | 无 | 移除未使用的组件 |
| `components/ui/toggle-group.tsx` | 无 | 移除未使用的组件 |
| `components/ui/toggle.tsx` | `toggle-group.tsx` | 移除未使用的组件 |

工作台组件只有 `components/flow/shell.tsx` 一个使用者。使用方传入自己的首页、分组、账号菜单和面板，提供独立的历史记录，不传模板的项目和对话示例。移除模板虚构项目、演示任务、建议来源和示例文档的内容。保留对外组件签名，页面可用的菜单、快捷键、拖动与画布交互继续对照。

### 工作台拆分

- 拆掉了 `app-shell.tsx` 里未用的虚构项目、内置上手任务、工作区和账号的样例操作、新闻卡、示例工具、推荐来源与文档。产品使用自己的菜单和分组，原来就关闭了上手卡与新建标签。保留所有可导入的名称，含示例变量的空集合。
- 入口只负责公开原有的 56 个名称。`components/shell/layout` 管列宽、抽屉、焦点；`navigation` 管分组和历史入口；`history` 管列表、拖动、归档和重命名；`menus` 管菜单与搜索；`canvas` 管标签和预览，`document`、`sheet`、`folder` 保留编辑能力。`styles` 按原顺序组装原样式。
- 6 个整份移入 UI 的组件在原编译条件下单独检查，未降低其他组件的要求。使用 TypeScript 检查与同一份浏览器基线，补了操作面板与历史记录测试。六个[画布用例](../../packages/web-kit/test/canvas.test.tsx)额外核对文档、文件夹、表格读写与初次渲染。旧版与新版各用 205 个公式、14 种首格值和 7 个读取位置，20,090 次结果一致。包含错误、循环、重复读取和空值。没有真人资料，也没有在真实文件系统或剪贴板上试编辑。
