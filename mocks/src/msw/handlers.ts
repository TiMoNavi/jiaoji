/**
 * 模拟 API（MSW 2）。覆盖：画像草稿读写、活动上下文、对话 SSE（本轮流式 + 断线续传回放）。
 *
 * 浏览器中使用：在 apps/web 执行 `pnpm dlx msw init public`，然后
 *   import { worker } from "@jiaoji/mocks/browser"; await worker.start();
 * Node / 测试中使用：
 *   import { server } from "@jiaoji/mocks/node"; server.listen();
 */
import type { SseEventInput } from "@jiaoji/schema";
import { DraftPatchRequest, apiError, encodeSse } from "@jiaoji/schema";
import { http, HttpResponse } from "msw";
import { SAMPLE_EVENT_ID, createEventReadStub } from "../events/hackathon";
import { DraftStore, VersionConflictError } from "../mcp/draft-store";
import { amberProfile } from "../profiles/amber";
import { casualProfile } from "../profiles/casual";
import { hackathonDevProfile } from "../profiles/hackathon-dev";
import type { ReplayScript } from "../sse/replay";
import { hackathonOpeningScript, runReplay } from "../sse/replay";

export interface MockApiOptions {
  /** API 根地址；浏览器中用相对路径即可（默认 ""，匹配任意源） */
  baseUrl?: string;
  /** SSE 事件之间的间隔（毫秒），测试中用 0 */
  sseDelayMs?: number;
  store?: DraftStore;
  /** conversation id → 回放脚本；默认所有会话都用黑客松开场脚本，写入 hack-demo 草稿 */
  scriptFor?: (conversationId: string) => ReplayScript;
}

export const MOCK_DRAFTS = {
  amber: amberProfile,
  "hack-demo": hackathonDevProfile,
  "casual-demo": casualProfile,
};

export function createMockStore(): DraftStore {
  return new DraftStore(MOCK_DRAFTS);
}

function json(status: number, body: unknown) {
  return HttpResponse.json(body as Record<string, unknown>, { status });
}

function sseResponse(events: SseEventInput[], delayMs: number): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const e of events) {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        controller.enqueue(encoder.encode(encodeSse(e)));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  });
}

export function createHandlers(opts: MockApiOptions = {}) {
  const base = opts.baseUrl ?? "";
  const store = opts.store ?? createMockStore();
  const delay = opts.sseDelayMs ?? 30;
  const scriptFor = opts.scriptFor ?? (() => hackathonOpeningScript("hack-demo", SAMPLE_EVENT_ID));
  const eventRead = createEventReadStub();
  /** 每个会话的事件日志，用于 Last-Event-ID 补发 */
  const logs = new Map<string, SseEventInput[]>();

  return [
    http.get(`${base}/api/health`, () => HttpResponse.json({ ok: true, mock: true })),

    http.get(`${base}/api/drafts/:id`, ({ params }) => {
      const rec = store.get(String(params.id));
      if (!rec) return json(404, apiError("not_found", "草稿不存在").body);
      return HttpResponse.json({
        draft_id: rec.draftId,
        draft_version: rec.version,
        profile: rec.profile,
      });
    }),

    http.patch(`${base}/api/drafts/:id`, async ({ params, request }) => {
      const id = String(params.id);
      if (!store.get(id)) return json(404, apiError("not_found", "草稿不存在").body);
      const parsed = DraftPatchRequest.safeParse(await request.json().catch(() => null));
      if (!parsed.success) {
        const e = apiError("validation_failed", "请求格式不正确", parsed.error.issues);
        return json(e.status, e.body);
      }
      try {
        const rec = store.patch(id, parsed.data.base_version, parsed.data.ops);
        return HttpResponse.json({ draft_version: rec.version, applied: parsed.data.ops.length });
      } catch (err) {
        if (err instanceof VersionConflictError) {
          const e = apiError("version_conflict", "草稿已经被更新，请刷新后再改", {
            current_version: err.currentVersion,
          });
          return json(e.status, e.body);
        }
        const e = apiError("validation_failed", (err as Error).message);
        return json(e.status, e.body);
      }
    }),

    http.get(`${base}/api/events/:id/context`, async ({ params }) => {
      return HttpResponse.json(await eventRead.context(String(params.id)));
    }),

    // 发一轮消息：响应体就是本轮的 SSE 流
    http.post(`${base}/api/conversations/:id/turns`, ({ params }) => {
      const cid = String(params.id);
      const log = logs.get(cid) ?? [];
      const last = log.at(-1)?.id ?? 0;
      const events = runReplay(scriptFor(cid), store, { startId: last + 1 });
      logs.set(cid, [...log, ...events]);
      return sseResponse(events, delay);
    }),

    // 断线续传：补发 Last-Event-ID 之后的事件
    http.get(`${base}/api/conversations/:id/stream`, ({ params, request }) => {
      const cid = String(params.id);
      const after = Number(
        request.headers.get("last-event-id") ?? new URL(request.url).searchParams.get("after") ?? 0,
      );
      const events = (logs.get(cid) ?? []).filter((e) => e.id > after);
      return sseResponse(events, delay);
    }),
  ];
}
