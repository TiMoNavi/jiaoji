import { method, query } from "@jiaoji/schema";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { InternalCallError, internalClient } from "../src/internal";
import { withRequestId } from "../src/runtime";

const Input = z.object({});
const Output = z.object({ n: z.number() });
const contract = { read: query(Input, Output), write: method(Input, Output) };

function client(responses: Array<() => Response>) {
  const sent: Headers[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    sent.push(new Headers(init.headers));
    return responses[Math.min(sent.length - 1, responses.length - 1)]!();
  }) as unknown as typeof globalThis.fetch;
  return { sent, api: internalClient("demo", contract, { url: "http://demo", token: "t", fetch }) };
}

const down = () => new Response(null, { status: 503 });
const up = () => Response.json({ n: 1 });
const refused = (): Response => {
  throw new TypeError("connect ECONNREFUSED");
};

describe("内部调用", () => {
  it("只读方法在对方暂时不在时再试一次", async () => {
    for (const first of [down, refused]) {
      const { api, sent } = client([first, up]);
      await expect(api.read({})).resolves.toEqual({ n: 1 });
      expect(sent).toHaveLength(2);
    }
  });

  it("只试一次，仍然失败就报错", async () => {
    const { api, sent } = client([refused]);
    await expect(api.read({})).rejects.toBeInstanceOf(InternalCallError);
    expect(sent).toHaveLength(2);
  });

  it("写方法不重试，避免做两遍", async () => {
    const { api, sent } = client([down, up]);
    await expect(api.write({})).rejects.toBeInstanceOf(InternalCallError);
    expect(sent).toHaveLength(1);
  });

  it("超时不重试", async () => {
    const { api, sent } = client([
      () => {
        throw new DOMException("超时", "TimeoutError");
      },
      up,
    ]);
    await expect(api.read({})).rejects.toBeInstanceOf(InternalCallError);
    expect(sent).toHaveLength(1);
  });

  it("回应对象不是当前全局的 Response 也认得出", async () => {
    const foreign = () =>
      ({ ok: true, status: 200, json: async () => ({ n: 1 }) }) as unknown as Response;
    const { api, sent } = client([foreign]);
    await expect(api.write({})).resolves.toEqual({ n: 1 });
    expect(sent).toHaveLength(1);
  });

  it("带上当前请求号", async () => {
    const { api, sent } = client([up]);
    await withRequestId("req-1", () => api.read({}));
    expect(sent[0]!.get("x-request-id")).toBe("req-1");
  });
});
