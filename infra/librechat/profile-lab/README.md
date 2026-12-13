# 画像访谈实验台

用来试跑 `skills/jiaoji-profile-builder` 和一组前端交互工具（选项卡、确认卡、预览、阶段），不碰正在运行的联调 LibreChat。

| 入口 | 内容 |
| --- | --- |
| http://127.0.0.1:3081 | 实验用 LibreChat，Agent「画像访谈实验」：DeepSeek（默认 `deepseek-v4-pro`）+ Skill + 8 个实验工具 |
| http://127.0.0.1:3082 | 预览页：模拟我们自己的前端，展示阶段条、AI 发出的卡片、画布草稿、清单进度和工具调用记录 |

LibreChat 渲染不了我们的卡片，所以对话里只看得到工具调用；卡片长什么样请看预览页。试跑时直接在 LibreChat 里打字回答卡片上的问题，例如“A 和 B”。

## 启动

依赖主 compose 已经在运行（共用 `jiaoji_default` 网络里的 MongoDB，库名 `JiaojiProfileLab`）。环境变量用主仓库的 `infra/.env`。

```bash
docker compose -f infra/librechat/profile-lab/compose.yaml --env-file <主仓库>/infra/.env up -d --wait
```

第一次启动时，在本机忽略文件 `infra/librechat/profile-lab/.local/login.json` 里写入 `{"email": "...", "password": "..."}`，然后创建管理员并导入 Skill 与 Agent：

```bash
docker exec jiaoji-profile-lab-lab-librechat-1 sh -c 'node config/create-user.js <email> "Profile Lab" lab <password> --email-verified=true </dev/null'
docker exec jiaoji-mongodb-1 mongosh --quiet JiaojiProfileLab --eval 'db.users.updateOne({email:"<email>"},{$set:{role:"ADMIN"}})'
docker exec -e LAB_URL=http://127.0.0.1:3080 jiaoji-profile-lab-lab-librechat-1 node /app/lab/seed.mjs
```

**改了 SKILL.md 之后**，再跑一次最后那条 `seed.mjs` 就行：它会删除旧版 Skill，重新导入并挂到 Agent 上。Skill 导入时会自动加上 `always-apply: true`，每轮都载入，不依赖模型自己去调用。改了 `mcp.mjs`、`quotes.mjs` 或 `state.mjs` 要重启容器：`docker restart jiaoji-profile-lab-lab-librechat-1`。

Docker 跑在远端主机上时，先把端口转发到本机：`ssh -N -L 3081:127.0.0.1:3081 -L 3082:127.0.0.1:3082 <docker 主机>`。

## 每次试跑

1. 在预览页选活动类型，点“开始新的一场”（会清空草稿）。
2. 在 LibreChat 里新开对话。实验台同一时间只有一份草稿，不按对话区分。`quote` 的核对也只看最近一条用户消息所在的那场对话。

也可以不开浏览器，用脚本聊（登录信息从 `.local/login.json` 读，不会打印出来）：

```bash
docker exec jiaoji-profile-lab-lab-librechat-1 node /app/lab/chat.mjs new "第一句话"
docker exec jiaoji-profile-lab-lab-librechat-1 node /app/lab/chat.mjs <conversationId> "接着说"
```

脚本按前端的显示规则打印：最后一次工具调用之前的文字标成“过程”，之后的才是回复。

## 文件

| 文件 | 作用 |
| --- | --- |
| `mcp.mjs` | 8 个实验工具（stdio MCP），字段说明写在工具描述里 |
| `state.mjs` | 草稿、卡片、清单的状态和校验，字段与 `packages/schema/src/blocks/p1.ts` 对齐 |
| `preview.mjs` | 预览页 |
| `events.json` | 四个虚构活动：黑客松、学术论坛、休闲局、职业交流会 |
| `seed.mjs` | 导入 Skill、创建 Agent |
| `quotes.mjs` | 对照对话记录核对 `quote`（读 LibreChat 的 Mongo） |
| `chat.mjs` | 不开浏览器，用接口和 Agent 聊一轮 |

工具和正式契约的对应关系见 [ui-tools-draft.md](../../../tasks/22-profile-skill/ui-tools-draft.md)。这里只做实验，不是正式实现。
