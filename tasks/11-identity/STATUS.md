# 11 · 身份与账号 · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

2026-12-11，身份 API、迁移和独立 Logto 联调配置已实现。API 入口与 Agent 会话认证已接入，增量迁移在本机 PostgreSQL 执行通过。Logto 浏览器短信登录链路待实际验收。

## 已完成

- OIDC 授权码流程校验 PKCE、state、nonce、令牌签名及 userinfo 的 subject。已验证手机号和微信 unionid 可关联已有账号。
- 首次登录补全昵称、年龄段与隐私政策和服务条款。支持会话、注销、handle 改名和历史地址解析、推荐同意撤回、身份域数据导出及注销事件。
- `pnpm check` 通过。身份集成测试使用 PGlite 和已验证 OIDC 声明替身，覆盖未满 14 周岁拒绝、重复登录、handle 冲突和冷却、旧地址有效期、微信归并和授权撤回事件。

## 进行中

- 独立本地 Logto 1.47.0 开发栈使用官方 HTTP SMS/Email 连接器和模拟投递服务。配置与复验步骤见 [Logto 与账号](../../infra/logto/README.md)。
- 2026-12-11，独立栈重试后通过健康检查。已从宿主机读取 `http://localhost:3311/oidc` 的 OIDC 发现文档，并在 Chrome 打开 `3312` 管理员初始化页。

## 阻塞与待决

- 真实短信、邮件和微信投递依赖线上连接器凭据，微信需平台资质。本地浏览器短信链路仍需初始化 Logto 管理员并配置 OIDC 客户端、登录体验和模拟连接器后验证。

## 对其他任务的请求

- 任务 10、12 已复用 `createIdentityModuleFromEnv().authenticate(request)`，后续受保护模块沿用这一入口。
- 23 的公开入口需提供正式隐私政策、服务条款并接入登录和注册接口。公开画像消费 handle 解析结果。

## 交接说明

- **来自 Docker 结构整理（2026-12-21，D56）**：`infra/logto/compose.dev.yaml` 已删除。Logto 开发改用主 compose 的 Logto（3001/3002）加 `pnpm infra --profile identity-mock up -d` 启动的 `verification`；`infra/logto/README.md` 和 `.env.example`（`LOGTO_ISSUER` 改为 3001）已同步。旧开发栈的库在卷 `jiaoji-logto-dev_logto-dev-db` 里，没有删除，其中配置的应用和连接器需要在主 Logto 里重新建一次。
- 环境变量见 `infra/logto/.env.example`。依照仓库惯例执行增量迁移。前端通过 `GET /api/account/me` 读取当前用户，跨模块清理消费 `account.deletion_requested`，推荐模块消费 `consent.changed`。
- 2026-12-11（任务 30/32 联调时修复）：`/auth/*` 原来返回 `Referrer-Policy: no-referrer`，浏览器提交注册表单时会发 `Origin: null`，被来源检查拒绝。已改为 `strict-origin`。网页前端经 Next 转发 `/api`，`AUTH_PUBLIC_ORIGIN` 应设为页面来源。
- 2026-12-12（集成分支 `claude/profile-service-integration-ee0b8d` 改了 `apps/api/src/auth/index.ts`）：
  - 新用户登录回调后跳到前端注册页（设置项 `registerPage`，环境变量 `AUTH_REGISTER_PAGE`，默认仍是 `/api/auth/register`）。新增 `GET /auth/registration`，返回协议版本和 `return_to`，没有待注册状态时返回 401。
  - `POST /auth/register` 可选 `invite_code`（4–16 位字母数字，格式不对返回 422）。注册成功后通过 `onInvite` 注入的加入函数入场，结果放在响应的 `invite` 里；入场失败（名额满、码失效）只返回错误，不影响注册。身份模块不读活动表，由 `apps/api/src/index.ts` 把活动服务的 `join` 接进来。
  - 测试在 `identity.test.ts` 的“前端注册页与邀请码”一组。
- 2026-12-12（续二）：`GET /auth/login` 没带 `return_to` 时回到 `/go`（按身份分流，规则见任务 14），不再回首页。`/register` 把 `/go` 也当作参与者入口，走进场页里的完整注册。
- 2026-12-12（续三）：新增 `apps/api/src/me/`（个人主页）：`GET/PATCH /me`、`PUT/DELETE /me/avatar`、`GET /avatars/{handle}`、`/me/contacts`（增删改，库里是 AES-256-GCM 密文，密钥 `CONTACT_ENCRYPTION_KEY`，没配这个变量时整个模块不开）、`/me/profile`（画像快照，过渡用）、`GET /profiles/{handle}`（别人打开的主页）。14–17 周岁（D5）：不能设“所有人可见”，主页、头像、联系方式只对同一场活动的人开放。联系方式每次被别人读到都记一条 `contact_access_log`。这是单密钥版本，信封加密留给任务 24。测试见 `apps/api/test/me.test.ts`。
