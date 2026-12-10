# LibreChat 本地联调

管理入口 [http://127.0.0.1:3080](http://127.0.0.1:3080)。使用虚构数据在原生管理界面验证。画布使用 LibreChat Artifacts。DeepSeek 官方接口返回的推理内容由 LibreChat 与正文分开展示。

先按照 [基础环境](../README.md) 生成 `infra/.env`，在其中设置 `DEEPSEEK_API_KEY`，再执行 `pnpm infra:up`。模型下拉菜单使用官方接口返回的 `deepseek-flash` 和 `deepseek-v4-pro`。

新环境可以交互创建本地管理员。

```bash
docker compose -f infra/compose.yaml --env-file infra/.env exec librechat node config/create-user.js admin@jiaoji.local "Jiaoji Admin" jiaoji-admin --email-verified=true
```

`node infra/librechat/seed.mjs` 读取本机忽略文件 `infra/.local/librechat-login.json` 中的 `email` 和 `password`，导入三个占位 Skill，并创建或更新「交集本地联调」Agent。

从仓库根目录登记需要读取的外链。

```powershell
powershell -NoProfile -File infra/librechat/submit-link.ps1 -Url https://github.com/deepseek-ai/DeepSeek-V3
```

在 Agent 对话里发送登记过的链接，并要求读取仓库、调用画像占位工具、以 HTML Artifact 展示结果。GitHub 支持公开账号和仓库首页。MDN、英文 Wikipedia 和 example.com 支持读取公开 HTTPS 页面。占位工具只返回状态。
