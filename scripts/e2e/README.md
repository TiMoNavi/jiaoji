# 整套联调

真实的进程（core、联系方式、材料、推荐三个服务，网关，worker）接真实的 Postgres 和 Redis，经网关走一遍
注册、建活动、交换联系方式、注销删除，再停掉联系方式服务检查降级。CI 的 `e2e` 任务跑的就是它。

登录用 `mock-oidc.mjs`：不验密码的假登录服务，只监听回环地址，**不能用于任何对外的环境**。

```bash
E2E_DATABASE_URL=postgres://用户:密码@localhost:5432/jiaoji_e2e E2E_REDIS_URL=redis://localhost:6379/9 pnpm e2e
```

数据库和 Redis 库要是专门给联调建的空库（库名须带 `e2e`）。脚本会建数据库角色
`jiaoji_no_contacts`、`jiaoji_contact`、`jiaoji_material` 和两个 `_e2e` 登录账号，角色属于整个 Postgres 实例，删掉联调库后仍然在。

接前端手动看：加 `E2E_KEEP=1` 跑完不退出，另开终端

```bash
API_ORIGIN=http://127.0.0.1:14200 pnpm --filter @jiaoji/web dev
```

打开 <http://localhost:3000/api/auth/login?return_to=/events>，点一个测试用户登录。
链接后加 `&login_hint=名字` 可以直接以新用户进入注册页。

## 覆盖不到的

Logto 本身、AI 对话和找人（需要 LibreChat 和模型密钥）、材料上传与解析、画像发布、容器镜像。
