# 整套联调

页面拼装、14 个业务服务、网关和 worker 分进程接真实的 Postgres 和 Redis。经网关走注册、建场、报名、组队、附件、名单、统计、画像、交换联系方式、助手权限和注销等流程，最后停掉联系方式服务检查降级。具体以 [run.mjs](run.mjs) 为准。

登录用 `mock-oidc.mjs`：不验密码的假登录服务，只监听回环地址，**不能用于任何对外的环境**。

```bash
E2E_DATABASE_URL=postgres://用户:密码@localhost:5432/jiaoji_e2e E2E_REDIS_URL=redis://localhost:6379/9 pnpm e2e
```

请用专门的测试实例。先建好空的起始库，名字须含 `e2e`，Postgres 需有 citext 和 vector 扩展，Redis 也要使用独立测试库。脚本会跑迁移、建角色、设置 12 个服务测试账号并模拟注销，登录角色作用于整个实例。加 `E2E_SPLIT_DATABASES=1` 时还需要创建分库的权限，分别给各服务跑迁移。两次测试使用不同的起始库和 Redis 库。

推荐使用 Linux 版 Node。脚本直接执行 `node_modules/.bin/tsx`、用正斜线匹配服务入口并按进程组退出，这些在原生 Windows 上不能直接照搬。还需确保 [ports](run.mjs) 里的端口空闲，不要停止别人正在用的进程。

接前端手动看：加 `E2E_KEEP=1` 跑完不退出，另开终端

```bash
API_ORIGIN=http://127.0.0.1:14200 pnpm --filter @jiaoji/web dev
```

打开 <http://localhost:3000/api/auth/login?return_to=/events>，点一个测试用户登录。
链接后加 `&login_hint=名字` 可以直接以新用户进入注册页。

## 覆盖不到的

Logto 本身、AI 对话和找人（需要 LibreChat 和模型密钥）、材料上传与解析、画像发布、容器镜像。
