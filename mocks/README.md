# @jiaoji/mocks · 模拟数据与模拟 API

依赖还没就绪时用它开发：前端不必等后端，后端可以先针对 schema 写测试。

| 内容 | 位置 |
| --- | --- |
| Amber 的 profileData v2 | `src/profiles/amber.ts`（真人，**只限授权范围内使用**：仅本仓库开发测试，不得用于对外演示或公开截图） |
| 短样例：黑客松、休闲（虚构人物） | `src/profiles/hackathon-dev.ts`、`src/profiles/casual.ts` |
| 示例黑客松与 `EventRead` 桩 | `src/events/hackathon.ts`：`createEventReadStub()` 固定返回示例黑客松 |
| 草稿存储与 `profile.*` 工具桩 | `src/mcp/draft-store.ts`：`DraftStore.propose / digest / patch` |
| SSE 回放 | `src/sse/replay.ts`：`runReplay(script, store)` |
| MSW handlers | `src/msw/handlers.ts`；Node 用 `@jiaoji/mocks/node`，浏览器用 `@jiaoji/mocks/browser` |

## 模拟 API

| 路由 | 说明 |
| --- | --- |
| `GET /api/drafts/:id` | 草稿：`amber`、`hack-demo`、`casual-demo` |
| `PATCH /api/drafts/:id` | `{ base_version, ops: CanvasOp[] }`；版本落后返回 409 `version_conflict` |
| `GET /api/events/:id/context` | 示例黑客松的 `EventContext` |
| `POST /api/conversations/:id/turns` | 响应体是一轮访谈的 SSE 流（会真的写入 `hack-demo` 草稿） |
| `GET /api/conversations/:id/stream` | 带 `Last-Event-ID` 补发漏掉的事件 |

```ts
// Node / Vitest
import { createMockServer } from "@jiaoji/mocks/node";
const server = createMockServer({ baseUrl: "http://localhost:4000" });
server.listen();

// 浏览器（先在 apps/web 执行 pnpm dlx msw init public）
import { createMockWorker } from "@jiaoji/mocks/browser";
await createMockWorker().start();
```

图片使用 `/mock-media/...` 占位路径，文件本身不提供。**不要**使用 `references/profile-template/qr-*.png`。
