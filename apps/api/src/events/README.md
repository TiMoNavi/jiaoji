# 活动模块（任务 30）

数据结构见 `packages/schema/src/event.ts`，设计见 [11](../../../../docs/design/11-event-creation.md)。

## 接口

写接口要求登录，且 `Origin` 等于 `AUTH_PUBLIC_ORIGIN`。“主办方”以外的人访问管理接口一律返回 404。

| 方法与路由 | 谁能用 | 作用 |
| --- | --- | --- |
| `GET /api/events` | 登录用户 | 我主办的、我参加的 |
| `POST /api/events` | 登录用户 | 建草稿，内容可以只填一部分 |
| `POST /api/events/ai-draft` | 登录用户 | `{ idea }`，返回起草建议，不写数据库 |
| `GET /api/events/by-conversation/:conversationId` | 对话主人 | 对话里正在起草的活动，给右栏预览读 |
| `GET /api/events/:id` | 主办方 | 读活动（含面向人群） |
| `PATCH /api/events/:id` | 主办方 | 改活动，只传要改的字段 |
| `POST /api/events/:id/publish` | 主办方 | 发布，生成邀请码和活动档案 |
| `POST /api/events/:id/code` | 主办方 | 换邀请码，旧码立即失效 |
| `GET /api/events/:id/members` | 主办方 | 成员列表 |
| `PATCH /api/events/:id/members/:userId` | 主办方 | `action`：`approve`、`reject`、`remove` |
| `GET /api/events/:id/context` | 主办方 | AI 读到的活动上下文 |
| `POST /api/events/:id/leave` | 成员 | 退出 |
| `GET /api/invites/:code` | 任何人 | 公开的活动信息，**不含面向人群** |
| `POST /api/invites/:code/join` | 登录用户 | 报名，返回 `active` 或 `pending` |

## AI 起草

设置了 `DEEPSEEK_API_KEY`（或 `EVENT_DRAFT_API_KEY`）才开通。`EVENT_DRAFT_BASE_URL`、`EVENT_DRAFT_MODEL` 可以换成别的兼容 OpenAI 聊天接口的服务。发给模型之前会遮掉联系方式。

## 给其他模块

画像和推荐模块在服务端用 `createEventModule(...).read`（实现 `EventRead`），不要直接读 `events` 表，也不要经 HTTP。

## 还没做

邀请码的有效期和次数上限、时段切换（`event.phase.changed`）、主办方转交、微信群码、邀请码查询的限流。

## 对话里起草（决定 D31）

`tools.ts` 实现 `event.get_draft`、`event.propose`，经 MCP 网关的 `event` 命名空间交给 Agent。

- 草稿跟着对话：`conversations.event_id` 指向它，第一次读取时自动新建。只有 `module = "event"` 的对话能用。
- 文案字段（名称、副标题、关键词、简介、面向人群、类型）AI 可直接写；事实字段必须 `origin: "said"` 并带 `quote`，要在这场对话里**用户自己**的消息中找到（忽略空白和标点），否则拒绝并说明原因。
- 含手机号、邮箱或占位符的内容拒绝写入。清空选填项可以，清空类型不行。
- 没有发布、邀请码、成员相关的工具。
