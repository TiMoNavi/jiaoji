# Logto 与账号

身份中心使用 Logto 1.47.0。浏览器和 API 使用同一个公开来源。反向代理将 `/api/auth/*` 和 `/api/account/*` 转给 Hono。生产使用 HTTPS，并在公开来源提供 `/terms` 和 `/privacy` 页面。

## 本机手机号和邮箱联调

2026-12-21 起不再有独立的 Logto 开发栈（原 `compose.dev.yaml`）。用主 compose 里的 Logto（`3001`，管理台 `3002`），再启用模拟投递服务 `verification`。短信和邮件回调只在 compose 网络内可访问。

```bash
pnpm infra --profile identity-mock up -d --wait
```

1. 打开 [Logto 管理台](http://localhost:3002) 并完成管理员初始化。
2. 在「应用」中新建传统 Web 应用。把 `http://localhost:4000/api/auth/callback` 加进回调白名单。
3. 在「连接器」中添加 HTTP SMS 和 HTTP Email。SMS 的 `endpoint` 用 `http://verification:8080/sms`，Email 用 `http://verification:8080/email`。模拟投递服务在容器日志中提供验证码。
4. 在「登录体验」里启用手机号验证码和邮箱验证码，注册要求验证相应标识。Logto 执行发送与验证码尝试限制，本地模拟服务对每个收件地址每 60 秒接受一次发送。
5. 将 [环境字段](.env.example) 加到本地 API 环境。使用第 2 步的应用 ID 和密钥。通过 `node -p "require('node:crypto').randomBytes(32).toString('hex')"` 生成并持久保存 `IDENTITY_HASH_KEY`。三个政策变量填写用户实际看到的政策版本。
6. 运行业务库增量迁移，启动 API，打开 [本地登录](http://localhost:4000/api/auth/login)。

```bash
docker compose -f infra/compose.yaml --env-file infra/.env logs --tail 20 verification
```

完成 Logto 验证后，首次登录进入注册补全页。回访登录复用账号，`GET /api/account/me` 返回项目用户 UUID。HTTP 登录和非 Secure Cookie 仅适用于开发环境的回环地址。

## API

| 方法 | 路由 | 输入或结果 |
| --- | --- | --- |
| GET | `/api/auth/login?return_to=/workspace` | 跳转 Logto。返回路径必须在当前站点 |
| GET | `/api/auth/callback` | OIDC 授权码、PKCE、state、nonce、签名与 userinfo sub 校验 |
| GET / POST | `/api/auth/register` | 页面或 JSON。提交 `display_name`、`birth_year`、`terms_version`、`privacy_version` |
| POST | `/api/auth/logout` | 清除当前本地会话，下次登录要求 Logto 重新验证 |
| GET / DELETE | `/api/account/me` | 当前账号或排队注销。注销立即撤销全部本地会话 |
| GET | `/api/account/consents` | 已记录的同意及当前政策版本 |
| PATCH | `/api/account/consents/match` | `granted` 为布尔值。授权须带 `policy_version`，撤回时可省略 |
| PATCH | `/api/account/handle` | `handle` |
| GET | `/api/account/handles/:handle` | 当前 `handle` 与 `redirect`，由公开主页消费 |
| GET | `/api/account/export` | 下载身份域的账号、登录方式、同意记录 |

写接口要求 `Origin` 等于 `AUTH_PUBLIC_ORIGIN`。Cookie 名为 `jiaoji_session`，有效期七天，数据库保存随机令牌的摘要。原始联系方式和出生年份均不写入业务用户表。资料年龄按北京时间的当年减出生年份计算。

其他模块通过 `createIdentityModuleFromEnv()` 的 `authenticate(request)` 获取有效用户 UUID。匹配索引消费 `consent.changed`。注销清理由各领域消费 `account.deletion_requested`，个人画像和材料等领域需要补充各自的导出。

## 线上连接器

手机号使用已报备短信签名和模板的服务。邮箱使用实际邮件连接器。在 Logto 的安全设置保留验证码过期、重发间隔和尝试次数限制。

服务号网页授权和开放平台网站应用扫码登录需要对应资质。将两者绑定到同一个微信开放平台账号，分别注册 Logto 提供的回调地址。启用 `LOGTO_WECHAT_ENABLED`，按部署配置填写连接器 target，并确认 Logto 的 userinfo 返回经验证的 `identities` 以及微信 `unionid`。同一微信 target 的两种交互由 Logto 归并，跨 target 按 unionid 归并，手机号关联要求该号码已被 Logto 验证。发生多个业务账号冲突时返回 409。
