import { SseEvent, decodeSseBlock } from "@jiaoji/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMockServer } from "../src/node";

const BASE = "http://mock.local";
const server = createMockServer({ baseUrl: BASE });

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

async function readSse(res: Response) {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter(Boolean)
    .map((b) => decodeSseBlock(b)!)
    .map((e) => SseEvent.parse({ id: e.id, type: e.type, data: e.data }));
}

describe("模拟 API", () => {
  it("读草稿", async () => {
    const res = await fetch(`${BASE}/api/drafts/amber`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      draft_version: number;
      profile: { owner: { displayName: string } };
    };
    expect(body.profile.owner.displayName).toBe("Amber / 加七");
  });

  it("写草稿：版本落后返回 409 和统一错误格式", async () => {
    const { draft_version } = (await (await fetch(`${BASE}/api/drafts/casual-demo`)).json()) as {
      draft_version: number;
    };
    const ok = await fetch(`${BASE}/api/drafts/casual-demo`, {
      method: "PATCH",
      body: JSON.stringify({
        base_version: draft_version,
        ops: [{ op: "layout.set", template: "bento" }],
      }),
    });
    expect(ok.status).toBe(200);
    const stale = await fetch(`${BASE}/api/drafts/casual-demo`, {
      method: "PATCH",
      body: JSON.stringify({
        base_version: draft_version,
        ops: [{ op: "layout.set", template: "card" }],
      }),
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "version_conflict", details: { current_version: draft_version + 1 } },
    });
  });

  it("不存在的草稿返回 404", async () => {
    const res = await fetch(`${BASE}/api/drafts/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("活动上下文", async () => {
    const res = await fetch(`${BASE}/api/events/6f1c9a52-3c1e-4c55-9a51-2f0d7c8e1a01/context`);
    expect(((await res.json()) as { profile: { kind: string } }).profile.kind).toBe("hackathon");
  });

  it("发一轮消息得到合法的 SSE 流，canvas.patch 与草稿版本一致；断线后能补发", async () => {
    const res = await fetch(`${BASE}/api/conversations/c1/turns`, { method: "POST", body: "{}" });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = await readSse(res);
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("message.started");
    expect(types.at(-1)).toBe("message.done");
    for (const t of [
      "message.delta",
      "tool.started",
      "tool.finished",
      "canvas.patch",
      "ui.directive",
      "checklist",
    ]) {
      expect(types).toContain(t);
    }
    const ids = events.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));

    const patch = events.find((e) => e.type === "canvas.patch")!;
    const draft = (await (await fetch(`${BASE}/api/drafts/hack-demo`)).json()) as {
      draft_version: number;
    };
    expect(patch.type === "canvas.patch" && patch.data.draft_version).toBe(draft.draft_version);

    const resume = await fetch(`${BASE}/api/conversations/c1/stream`, {
      headers: { "Last-Event-ID": String(ids[4]) },
    });
    const missed = await readSse(resume);
    expect(missed.map((e) => e.id)).toEqual(ids.slice(5));
  });
});
