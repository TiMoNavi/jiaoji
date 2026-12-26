# 交集进度

- 阶段 1 · 重新定义产品和使用场景
- 状态：等待确认
- 产品方最近一次答复原话：尚未收到本轮停点答复。2026-12-25 的方向与协作约定见 [D68、D69](design/10-decisions.md)。

## 2026-12-26 · 停点 1 · `codex/phase-1`

- [产品定义与试走方法](product/README.md)、[五场使用场景](product/scenarios.md)、[机制](product/mechanisms.md)、[实施计划](product/plan.md)、[可点击线框](product/wireframes/index.html)和[十道题](product/questions.md)齐全。改动仅为说明和结构稿。未改产品、依赖、数据库或主干。
- `git fetch --all --prune` 成功，`origin/main` 仍为 `8d909a6`。`git merge --no-edit origin/main` 输出 `Already up to date.`，`git diff --check origin/main HEAD` 通过。GitHub 复核仓库为私有，除本阶段分支外仍有 #53 和 #2 待定。
- 当前等仓库主人答复。明确收到“停点 1 通过”后记录原话和日期，再进入阶段 2。部分同意则先修订并重提。真实 AI 仍待通过 Codex 单独询问，配置完成不等于验证通过。

## 2026-12-26 · 评审交接 · `codex/p1-handoff`

- 根目录 README 和全局交接已标明当前能力、建议和限制。场景表增加 35 个画面入口，并在场景与第一版 32 条验收要求之间逐项核对。建议先沿用七种板块、学院复用自定义类型、复制只继承配置、暂停普通报名不关闭名单直通、理由只引用用户允许展示的事实。其余选择见十道题，均等产品方确认。
- `git archive --format=zip` 导出 wireframes 目录并解压，包内 8 个文件。用本机 Chrome 分别在仓库版、解压版、单文件版打开 35 个场景链接，各 35/35 对应预期标题，合计覆盖 66 个画面。Node 对本轮 19 个文件检查了 199 个相对链接，缺失 0。`git diff --check origin/main` 通过，配置文件由 Git 忽略，未暂存。
- 临时网页、接口、PostgreSQL、Redis 都已退出，6 个本次使用的端口监听数为 0，未删除数据。下一步在阶段分支核对最新主干并提交停点 1。

## 2026-12-26 · 五场离线试走 · `codex/p1-wireframes` → `codex/phase-1`

- [试走入口](product/wireframes/index.html)包含黑客松 22、学院 12、学术会议 10、论坛 11、休闲局 11 个画面。补了返回修改、其他情况、键盘操作、角色交接和评审摘要。修正窄屏底部操作挡住表单的问题。样例完全虚构，反馈只在当前页生效。
- 本机 Node + Playwright 驱动 Chrome 在 320×720、390×844、768×1024、1440×900 试走 264/264，页面无横向溢出、脚本报错或外部请求。手机和电脑另各过 48 项内容检查，覆盖错码、时间冲突、跳过、失去权限、重试等。四档宽度都验证了逐题改选、9 个跳转、返回保留、选中摘要和刷新重置。仓库外的单文件版也通过相同检查。未用真机。
- 本机 Node 校验 154 个函数，最长 24 行，单文件最多 233 行，线框脚本 ESLint 无报错。合入后在 LF 检出复跑 `pnpm check`，63.0 秒退出 0，格式和规范检查通过，37/37 个任务复用缓存。未把缓存记为新增测试。下一步检查交接、压缩包和最新主干。

## 2026-12-26 · 实施顺序和选择题 · `codex/p1-plan`

- [开发与验收](product/plan.md)分开列出保留现状的重构和 32 条第一版功能。每条写明谁在什么情况下做什么、怎么验、失败时怎么办。原规划标出被 D69 取代的安排。建议 #53 改后再合，#2 不合旧请求。
- [十道选择题](product/questions.md)含原来四个待定问题，推荐 A，尚未通过。用本机 Node 脚本联合检查两条任务分支，5 篇说明的 106 个本地链接有目标、35 行场景和 32 条功能编号完整、10 道题的选项与线框一致。下一步合并结构稿，复跑检查并整理交接。

## 2026-12-26 · 场景与规则 · `codex/p1-scenarios`

- 完成一页定义、五种活动从活动前到活动后的路径、身份和开关组合。核对直通不受普通名额约束、仅学号待核验先占行、比赛评分另查评委列表等差别。所有样例和推测已说明。
- `git diff --cached --check` 通过，按主干逐项检查 46 处指向仓库根目录和实现的相对链接，全部存在。下一步完成验收表、选择题和可以操作的结构稿。

## 2026-12-26 · 本机启动和验证基线 · `codex/p1-baseline`

- Node 24.22.1、pnpm 10.34.9。`pnpm install --frozen-lockfile` 首次下载停在 678 / 679，按锁文件校验 Windows SWC 包后，`pnpm install --offline --frozen-lockfile` 在原检出耗时 81.0 秒。随后在原目录补齐同一锁定包并验证载入。独立 LF 副本离线安装耗时 66.8 秒，直接验证 SWC 可载入。没有改变依赖或锁文件。
- `pnpm check` 首轮 98.6 秒退出 1，生成文件逐字比对遇到 CRLF，schema 包 29 通过、1 失败，整套提前停止。另建同一提交的干净 LF 检出，使用独立 Redis、`VITEST_MAX_WORKERS=1`、`TURBO_CONCURRENCY=2`、`TURBO_ENV_MODE=loose` 重跑。552.1 秒退出 0，37/37 任务成功，0 缓存，66 个测试文件，944 项通过、0 失败、13 跳过。
- `pnpm --filter @jiaoji/api exec vitest run test/service-wiring.test.ts test/match-exposure.test.ts --reporter=verbose --maxWorkers=1` 复核 15.1 秒，75 通过、13 原有条件跳过。13 项全是 [service-wiring](../apps/api/test/service-wiring.test.ts) 按服务是否有表、网关路径、内部接口或工具决定的组合。Redis 两项都跑了。未改断言。
- `pnpm db:check` 原生 Windows 4.2 秒退出 1，无法启动无扩展名的 drizzle-kit。用仓库外的 Node 启动适配直接运行同版本工具入口，32.5 秒退出 0，公共部分及 12 个有表服务均报告 `No schema changes`。
- `pnpm e2e` 连接独立 PostgreSQL 17.12（citext、pgvector 0.8.1）及 Redis 8.12.2。原命令 2.5 秒在启动迁移时失败，第一次适配 113.8 秒等不到材料服务。原因包括无扩展名的 tsx、Windows 入口路径分隔符、进程组退出方式和一个已占用端口。仅在本机临时启动器中改用 Node 加载同版 tsx、标准化入口路径、按本次子进程退出、把 onboarding 改到空闲端口。未改仓库脚本、业务代码或断言。
- 按上述适配重跑 `pnpm e2e`，单库 36.7 秒，`E2E_SPLIT_DATABASES=1` 分库 132.2 秒，各 17/17 步通过，均输出“联调通过”。登录是模拟的。覆盖注册、活动、组队、名单、统计、联系方式、注销和停服务后的降级等；没有验证真实存储、病毒扫描、升级已有数据、并发或真实 AI。
- `sh scripts/smoke-compose.sh` 运行前已在内存中备份配置，0.9 秒退出 127，`docker: command not found`，还原后逐字节相同。没有可用容器环境，未安装系统组件。没有部署。
- `pnpm --filter @jiaoji/api dev:local` 和 `pnpm --filter @jiaoji/web dev --hostname 127.0.0.1` 按 README 的本机地址启动。API 健康、网页转发健康及活动页均为 HTTP 200。Chrome 390×844 和 1440×900 以虚构用户走完测试登录、注册、活动列表和建场入口。内存数据库，不是真实登录。
- 仅检查到模型密钥本机已配置，未验证有效性。独立输入脚本以虚构值检查 19 项通过，不随仓库提交。等真实 AI 环境和费用确认的项目包括访谈、活动起草、找人、照片说明和相应评测。下一步核对场景与线框图。

## 2026-12-26 · 开工核对 · `codex/p1-baseline`

- 从 `origin/main` 的 `8d909a6` 建立 `codex/phase-1`。拦截推送的本地钩子用两条模拟输入测试，主干退出码 1，阶段分支退出码 0。没有推送主干。
- `git fetch --all --prune` 成功，`git branch -r --no-merged origin/main` 列出 4 条。逐个比对改动文件，`claude/live-check` 的统计刷新和 `claude/event-logic-fixes` 的六项规则修正分别已进入 #51、#52。后者与主干只差后续追加的决定记录。
- 本机没有 `gh`，用 GitHub 连接器复核仓库为私有，未关闭请求 2 个。#53 将进场方式与名单用途分开，并新增两个迁移。#2 把每小时曝光上限从 3 调到 20，主干已把实现移到推荐服务，每日上限仍为 12。
- 核对主干有 14 个业务服务、7 个现场模块、19 个非开发页。前端 1 个测试文件，`apps/api/test` 下 44 个测试文件。下一步在本机安装锁定依赖、启动并记录检查基线。
