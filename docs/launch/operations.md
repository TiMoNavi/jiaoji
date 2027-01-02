# 停点 5 · 在本机练习发布、退回和恢复

2027-01-02。跟着这份说明，可以用两个版本共用同一份虚构活动数据，换版后再退回，也可以把业务库和上传文件恢复到另一套空位置。命令在仓库根目录运行，以下用 PowerShell 举例。这里写操作步骤和通过条件，实际跑过哪些、结果如何，以本轮演练记录为准。

**遇到问题先保留现场。** 新版有问题、旧版还能读写当前数据时，运行 `node scripts/launch/ops/main.mjs rollback`。数据已经损坏时暂停写入，按第 3 节另库恢复，原库和原桶不动。

## 1. 从新环境准备两个版本

### 本机准备

1. 在两个独立目录分别取得已知可用版 A 和候选版 B。记下各自的 `git rev-parse HEAD`，保留旧版代码、运行进程和镜像编号。两边都用 Node 24 和仓库锁定的 pnpm，分别执行 `pnpm.cmd install --frozen-lockfile`、`pnpm.cmd extensions:sync`。不在同一份工作目录里来回改代码。
2. 只用本机回环地址、虚构人物和独立测试资源。先核对容器引擎、项目名、端口、数据库、私有桶和卷，不能指到已有真实环境。只在全新环境按[基础环境说明](../../infra/README.md)生成独立的 `infra/.env`，密钥不进命令、记录、截图和代码。机器已有配置时不覆盖。外网部署、改系统设置、收费和通知真人均需另行批准。
3. 每个操作终端用同一个 `OPS_HOME`，选本机仓库外、仅自己能读写、空间足够的空目录。第一次会自动创建。换一轮演练就另取一个目录。下例中的端口也可整体换成空闲端口。

```powershell
$env:OPS_HOME = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'jiaoji-ops\stop5-a'
$env:OPS_HEALTH_PATH = '/api/health'
```

### 按正式构建方式准备

项目只有一份 [Compose 配置](../../infra/compose.yaml)。先从 A 准备一次持久层和七个业务进程。这里的命令供有本机容器环境时使用，未包含对外部署。两个版本、所有终端都要指向同一个专用项目。先换掉示例项目名，在 `infra/.env` 中分配独立端口，避免端口与旧实例冲突。

1. 在 A 检查 `docker context show` 和 `docker ps`。本机作业不能连远端引擎。按[助手初始化顺序](../../infra/librechat/README.md)生成本版工具清单及运行配置，容器内的 `JIAOJI_MCP_AUTHORITY` 用 `agent:4006`。准备[登录应用和回调地址](../../infra/logto/README.md)，本机演练不用真人手机号或短信。
2. 在 A 设置 `$env:COMPOSE_PROJECT_NAME = 'jiaoji-stop5-a'`，运行 `pnpm.cmd infra --profile parser up -d --wait`。确认 PostgreSQL、Redis、私有存储、MongoDB、LibreChat、Logto、解析和扫描服务都健康。按助手说明完成本机初始化，核对调用方凭据、Agent 编号和权限。不得把初始化输出里的密钥写进报告。
3. 确认 `EVENT_CONSUMERS_ENABLED=1` 和 `EVENT_RELAY_ENABLED=1`。在 A 运行 `pnpm.cmd infra --profile parser --profile app up -d --build --wait`。迁移任务会按顺序执行迁移和角色授权。配置更新后按助手说明重启本轮的 LibreChat。检查 `pnpm.cmd infra --profile parser --profile app ps -a`，迁移应正常退出，入口、七个业务进程和后台任务应运行。网关 A 默认在 `127.0.0.1:4200`。
4. 在 B 使用同一份获准的本机配置和项目名。只构建并新增一个入口，不启动第二套后台任务。下面的 `$env:OPS_COMPOSE_ENV` 只放 A 的 `infra/.env` 绝对路径。先保留 A 的运行容器和镜像编号，因为开发配置里的镜像标签会复用。B 的入口与 A 使用同一容器网络和服务账号。

```powershell
$env:COMPOSE_PROJECT_NAME = 'jiaoji-stop5-a'
docker compose -f infra/compose.yaml --env-file $env:OPS_COMPOSE_ENV --profile app build api
docker compose -f infra/compose.yaml --env-file $env:OPS_COMPOSE_ENV --profile app run --detach --no-deps --publish 127.0.0.1:14201:4200 api
```

5. 两版各有网页和网关。用第 2 节的固定网页入口 `14200`。前端要在构建前写好 `API_ORIGIN`，并用同样的设置启动。公开站和登录应用分开构建，生产启动命令会同时启动它们。`SITE_ORIGIN` 和 `AUTH_PUBLIC_ORIGIN` 应对准用户实际访问的固定地址。正式身份服务需要 HTTPS，未准备好时只在隔离的本机联调流程验证业务，正式登录单独记为待核验。

```powershell
$env:NODE_ENV = 'production'
$env:JIAOJI_ENABLE_PREVIEW = '0'
$env:APP_HOST = '127.0.0.1'
$env:APP_PORT = '14301'
$env:SITE_PORT = '14401'
$env:SITE_SERVICE_ORIGIN = 'http://127.0.0.1:14401'
$env:SITE_ORIGIN = 'http://127.0.0.1:14200'
$env:AUTH_PUBLIC_ORIGIN = $env:SITE_ORIGIN
$env:API_ORIGIN = 'http://127.0.0.1:4200'
pnpm.cmd --filter @jiaoji/site build
pnpm.cmd --filter @jiaoji/web build
pnpm.cmd --filter @jiaoji/web start
```

**两版同时保留**，在两个目录各做一次第 5 步。每个版本内同时保留公开站和应用的构建产物。`/e/` 活动邀请和 `/p/` 个人链接由公开站提供，共用组件有改动时两个站都要重新构建。换版后分别打开旧海报码、分享链接和已登录应用，不能仅凭版本号或健康探测判断页面已更新。A 的 `API_ORIGIN` 直连 4200，B 直连 14201。B 的应用端口用 14302，公开站端口用 14402，`SITE_SERVICE_ORIGIN` 一起改。第 2 节固定入口仍用 14200，发布 14301 和 14302。此时 `/api/health` 经各自前端转给配对的网关。访问者只打开固定入口。前端代理和预览条件见[应用配置](../../apps/app/next.config.ts)和[启动脚本](../../apps/app/scripts/zones.mjs)。

业务服务若也变更，先在隔离环境按依赖顺序验证升级。改表要先做兼容旧版的变更，新旧两版都能读写才切入口。旧版仍在保留期内，不删旧列、旧表和旧文件。仅切入口不会替换业务容器、撤销迁移、恢复被误删的记录或切换登录配置。

## 2. 发布和一条命令退回

打开一个终端常驻运行 `node scripts/launch/ops/main.mjs serve 14200`。只监听 `127.0.0.1`。启动前在该终端设置 `OPS_HEALTH_PATH=/api/health`，默认路径为 `/`。下列命令在另一个终端执行。把 A、B 换成各版本真实的短提交号，保留两个不同的端口。

```powershell
node scripts/launch/ops/main.mjs publish A 14301
node scripts/launch/ops/main.mjs status
```

- 在 A 从固定入口打开一场虚构活动，记下活动和已报名人数。按第 3 节做一次完整备份，确认第 5 节的检查结果。
- 发布 B 只需 `node scripts/launch/ops/main.mjs publish B 14302`。先直连候选版，再通过固定入口核对成功状态和 `X-Jiaoji-Release`。候选不可用时保留原入口。切换后的复查失败会恢复原配置。运行中每隔 5 秒检查一次，连续三次失败会尝试切回经验证可用的上一版，不重放写请求。
- 在 B 再看刚才的同一场活动，做一件易核实的事，例如用虚构参加者报名。到主办方名单核对新记录。
- **退回**只需下列第一条命令。再用第二条查看当前版本、端口和健康情况。通过原地址确认 A 仍能读到 B 新增的报名、原有图片和名单。记录版本、人数变化和读取结果。只看版本标签不足以证明数据保住了。

```powershell
node scripts/launch/ops/main.mjs rollback
node scripts/launch/ops/main.mjs status
```

只保留一档可退版本，成功退回后不自动来回切。上一版也不可用时先修复旧进程再执行退回。切换只影响新请求，已经建立的连接可继续完成。不要在换版时重建数据库、替换私有桶、清空队列或删除卷。回环代理用于本机演练，公网入口、HTTPS 和生产流量切换另行安排。

## 3. 自动备份和空库恢复

| 要备份什么 | 代码中的位置 | 工具怎样核对 |
| --- | --- | --- |
| 业务库，包括头像、联系二维码和加密字段 | [身份](../../services/identity/src/db.ts)、[联系方式](../../services/contact/src/db.ts)等业务表 | PostgreSQL 导出和逐表读取使用同一快照，逐表比较行数、排序后整行内容的 SHA-256，另比序列值与是否用过 |
| 广场图片、自传海报、项目附件、简历、照片各尺寸和链接材料 | [广场](../../services/event/src/plaza/media.ts)、[海报](../../services/share/src/service.ts)、[附件](../../services/file/src/storage.ts)、[材料](../../services/material/src/files.ts)共用私有桶 | 全桶分页读取，不限文件前缀。核对必需的数据库引用，恢复后重新下载每个对象，比较键、字节数、SHA-256、类型和随文件保存的元数据 |
| 可选的 LibreChat 对话、消息和助手设置 | [容器配置](../../infra/compose.yaml)中的 MongoDB，按 [对话库备份工具](../../scripts/launch/ops/mongo.mjs) 整库导出 | 导出前后和恢复后各查一次，按集合比较名称、文档数和按 `_id` 排序后的扩展 JSON 内容摘要（SHA-256） |

用独立本机业务库和私有 S3 服务。源和目标都由本次演练独占。不要填内存存储或空占位地址。把所需凭据仅放入本机 `infra/.env`，或由本机启动器从该文件注入当前进程。工具不会把连接串、对象名、账号和口令打印出来。

| 环境变量 | 设置方法 |
| --- | --- |
| `OPS_DATABASE_URL` | 源业务库的 PostgreSQL 连接串，显式含用户名、回环主机、端口和库名，不带查询参数。需要读全库和导出快照的权限 |
| `OPS_RESTORE_DATABASE_URL` | 同一实例另建的新空库，库名与源不同，无其他客户端。不跑迁移。需要建表、创建扩展和恢复授权的权限 |
| `OPS_PG_DUMP`、`OPS_PG_RESTORE` | 可选。与服务器匹配的工具可执行文件绝对路径，留空时从进程 PATH 查找 |
| `S3_ENDPOINT`、`S3_BUCKET`、`S3_REGION` | 宿主能访问的本机 HTTP 端口，例如 `http://127.0.0.1:9000`，源私有桶名和地区。地区默认 `us-east-1` |
| `S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY` | 只用本次隔离实例的凭据。读源桶、列清单、写入并读回目标桶 |
| `OPS_RESTORE_BUCKET` | 同一端点上的另一个全新空私有桶，事先建好。不能与源桶同名 |
| `OPS_MONGO_CONTAINER`、`OPS_MONGO_DATABASE` | 备份对话时一同设置，恢复时也要提供。前者填本机 MongoDB 容器名，后者填这批 LibreChat 实际使用的源库名，须包含 `conversations` 和 `messages` 集合 |
| `OPS_RESTORE_MONGO_DATABASE` | 恢复对话时另取未使用过的库名，例如 `JiaojiLaunch_restore_01`，不预建。源和目标都用字母开头，最多 63 位字母、数字、下划线或短横线。不能用系统库、`test` 或仅大小写不同的同名库 |
| `OPS_DOCKER` | 可选。填本机 Docker 客户端可执行文件的绝对路径，默认从 PATH 查找 |

**要带上对话**，请在本机 MongoDB 7 容器中备好 `mongosh`、`mongodump`、`mongorestore` 和 `timeout`。工具用 `docker exec` 直接访问容器内回环端口 27017，无需在宿主机开放端口。只适用于本轮隔离环境里无需另传 MongoDB 凭据的普通集合。每条容器命令限时 9 分钟，Docker 客户端限时 10 分钟。工具不沿用 Docker 上下文或代理。默认连接本机命名管道或 Unix 套接字。使用本机回环 TCP 端口时，进程要已有 `DOCKER_HOST`、`DOCKER_TLS_VERIFY=1` 和 `DOCKER_CERT_PATH`，证书目录用本机绝对路径。不要连接远程引擎。

三项 MongoDB 变量全不填时，仍只备份和恢复业务库与文件。带对话库的备份要用新版工具恢复。恢复旧备份请在未设置这三项变量的终端执行。

**每轮备份前暂停写入**，包括业务、对话、后台任务、上传和删除，等待在途请求和扫描完成。工具不会代为暂停。第一次立即备份，以后每轮完成后等指定秒数再做。下面的 86400 秒代表一天，终端要保持运行。不带秒数只做一次。命令不安装系统任务。

```powershell
node --env-file=infra/.env scripts/launch/ops/main.mjs backup 86400
```

看到 `command=backup` 和 `id` 后，在另一个终端执行恢复。把编号换成刚才成功输出的编号。只有写完 `complete.json` 的目录才可恢复。没有写入文件时 `files=0`，这不能证明上传恢复通过。

```powershell
$backupId = Read-Host '完整备份编号'
node --env-file=infra/.env scripts/launch/ops/main.mjs restore $backupId
```

- 核对 `verified=true`，并对照两次的 `tables`、`rows`、`sequences`、`files`、`bytes`、`references`。再用隔离的读取进程指向新库、新桶，抽看一张图和一份已检查的附件，沿用原授权和加密配置。不要把文件本身放进报告。
- 带对话库时还要比对 `mongoCollections`（集合数）、`mongoDocuments`（文档总数）、`mongoBytes`（归档字节数）。写入前先核对归档大小、SHA-256、源库名和目标空闲状态。导入时再次确认新库名未被占用，只把源库的集合改名导入新库。确认 `verified=true` 后才算全部核对完成。不会切换 LibreChat 的连接。
- 两个数据库和私有桶不能共用一个事务。工具发现前后两次读取的文件或对话内容变化，会拒绝这一轮。只有 PostgreSQL 恢复在单个事务内完成。始终独占恢复目标，避免其他进程抢先写入。若中途失败，保留现场，换新的空库、空桶和对话库名再试，不在已有内容上重跑。
- 备份目录含私有明文数据，包括对话归档，只存本机受限目录，不进 Git、不上传。演练不含部署密钥、数据库实例角色、Logto 库、Redis 队列、桶权限及其他外部服务。正式使用还要另定密钥保管、独立副本、保留期和上述服务的恢复办法。
- 同一目录的备份与恢复互斥。拿不到锁的备份会发提醒，在下一次完整备份前请核对失败时间。异常退出后，先确认进程及子进程已结束，核对 `archive.lock` 或 `switch.lock` 里的进程号，再把遗留锁另名保存。不要删除备份、库或卷。

## 4. 四类提醒怎样收

另开一个终端专门接收提醒，运行 `node scripts/launch/ops/main.mjs alerts 1`。监测终端运行下列命令，地址按实际实例改。每次检查完成后隔 5 秒再查。去掉秒数只查一次，有事故时退出码为 1。

```powershell
$env:OPS_HEALTH_URLS = 'http://127.0.0.1:14200/api/health,http://127.0.0.1:4008/readyz'
node scripts/launch/ops/main.mjs monitor 5
```

| 类别 | 默认判断 | 本机怎样验证 |
| --- | --- | --- |
| `service` | 探针 5 秒内没有返回 2xx，或固定入口计数不可读。0 指入口，1 起按地址顺序 | 仅暂停这次演练启动的一个服务。等收件终端报对应序号，再恢复服务，核实恢复正常 |
| `errors` | 固定入口近一分钟至少 5 个响应，5xx 占比达到 10%。可改 `OPS_MIN_REQUESTS`、`OPS_ERROR_PERCENT` | 在下游暂停时，通过固定入口对依赖该服务的只读页面发少量请求，核对实际 5xx 数与总数。不要用 404 或手写日志代替 |
| `disk` | 备份目录所在盘可用空间低于 `OPS_MIN_FREE_MB`，默认 1024 MiB。其他数据盘用 `OPS_DISK_PATHS` 追加本机目录，Windows 用分号分隔 | 在单独终端把阈值临时调高到当前空闲空间以上，运行一次监测，再恢复阈值。记录真实空闲值与演练阈值，不把盘写满 |
| `backup` | 备份命令失败即时提醒。监测还查没有成功记录、运行超过 30 分钟、成功记录距今超过 `OPS_MAX_BACKUP_SECONDS`，默认 25 小时 | 在单独终端把 `OPS_PG_DUMP` 临时指向不存在的文件，运行一次备份，确认失败和签收。恢复正确路径，重新完成备份 |

监测同一故障持续时不重复发，恢复后再出现会重发。收件端按编号签收，`sent=true` 与 `received=true` 的 `id` 应一致。`node scripts/launch/ops/main.mjs alerts` 可复核全部提醒与签收时间。这里是本机文件收件箱，不发给真人。磁盘已经不可写时只可能在控制台看到发送失败，需要独立的外部通知渠道才能防范整机停机。

## 5. 每次发布前只挑这一小组

1. 在隔离测试环境按[八条线的运行说明](../../scripts/launch/README.md)逐条执行 `node scripts/launch/run.mjs <步骤名>`，换成说明里的实际步骤名。办活动、第一次参加、写画像、分享和撤回、找人加好友、交作品、无画像休闲局、异常恢复各一次。检查两端是否真的发生变化。真实模型由负责人控制授权和预算，没跑的环节单列。
2. 用现有的小组检查入口转发、报名与通知。只补跑失败项。

```powershell
pnpm.cmd --filter @jiaoji/gateway exec vitest run test/gateway.test.ts
pnpm.cmd --filter @jiaoji/api exec vitest run test/entry-registration.test.ts test/entry-notifications.test.ts
node --test --test-concurrency=1 scripts/e2e/organizer-offline.test.mjs
```

3. 核对正式构建关闭假登录、开发预览和测试账号。至少抽一条报名、一次权限拒绝、一次文件读回，核对后台通知。确认本次备份完整、监测正常、旧版仍能启动，验证第 2 节的退回路径。任一项失败时保留旧入口，记清版本、现象和下一步。
4. 结构和服务装配有变化时按仓库规则补相应检查。整仓检查集中在停点做一次，300 人签到只按本轮安排测一次。真实手机、微信、短信和外网连通性须在部署获准后另验。
