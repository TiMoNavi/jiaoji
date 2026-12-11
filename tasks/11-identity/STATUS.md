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

- 环境变量见 `infra/logto/.env.example`。依照仓库惯例执行增量迁移。前端通过 `GET /api/account/me` 读取当前用户，跨模块清理消费 `account.deletion_requested`，推荐模块消费 `consent.changed`。
- 2026-12-11（任务 30/32 联调时修复）：`/auth/*` 原来返回 `Referrer-Policy: no-referrer`，浏览器提交注册表单时会发 `Origin: null`，被来源检查拒绝。已改为 `strict-origin`。网页前端经 Next 转发 `/api`，`AUTH_PUBLIC_ORIGIN` 应设为页面来源。
