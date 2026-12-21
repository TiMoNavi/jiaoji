# 收件箱与发送请求端到端回放

日期：2026-12-20

## 覆盖流程

- 收件箱待处理状态，桌面 1440px 与移动端 390px
- 从收件箱打开用户画像，桌面与移动端
- 同意介绍请求，确认状态变为“已连接”，并显示已授权联系方式
- 找人流程打开介绍请求，检查留言，确认发送，显示“介绍请求已发送”

## 截图

| 文件 | 场景 |
| --- | --- |
| `01-inbox-pending-390.png` | 移动端收件箱待处理 |
| `01-inbox-pending-1440.png` | 桌面端收件箱待处理 |
| `02-inbox-profile-390.png` | 移动端用户画像 |
| `02-inbox-profile-1440.png` | 桌面端用户画像 |
| `03-inbox-accepted-390.png` | 移动端同意后状态 |
| `03-inbox-accepted-1440.png` | 桌面端同意后状态 |
| `04-send-request-review-390.png` | 发送请求前检查留言 |
| `05-send-request-confirm-390.png` | 发送请求二次确认 |
| `06-send-request-sent-390.png` | 发送请求成功 |
| `run.mjs` | Playwright 回放脚本 |

## 验证结果

- `pnpm --filter @jiaoji/api exec vitest run test/contacts.test.ts` 通过，1 个文件，1 个测试
- `pnpm --filter @jiaoji/web typecheck` 通过
- 浏览器回放通过，输出 `send state true`

可从仓库根目录运行 `node artifacts/e2e/2026-12-20/run.mjs` 重新生成截图。

浏览器回放使用 Playwright 的隔离 API fixture。它验证页面的请求、状态切换和渲染，联系人接口的数据库行为由上面的 API 集成测试覆盖。
