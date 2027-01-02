import { afterEach, expect, test, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { deliverByEditor, EditorChanged } from "../src/editor";

const source = { targetId: randomUUID(), eventId: randomUUID() };
const profile = { brief: { id: source.targetId, name: "试用同学" } };
const editor = randomUUID();
const signal = new AbortController().signal;
const send = () => deliverByEditor(editor, source, "想讨论路线标记", randomUUID(), signal);
function setup() {
  const document = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", new EventTarget());
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  return { document, fetcher };
}
afterEach(() => vi.unstubAllGlobals());

test("没有推荐号的入口换账号后，旧草稿不能以别人身份发送", async () => {
  const { fetcher } = setup();
  fetcher
    .mockResolvedValueOnce(Response.json(profile))
    .mockResolvedValueOnce(Response.json({ id: randomUUID() }));
  await expect(send()).rejects.toBeInstanceOf(EditorChanged);
  expect(fetcher.mock.calls.map(([, options]) => options?.method)).toEqual(["GET", "GET"]);
  expect(fetcher.mock.calls[1][0]).toBe("/api/account/me");
});

test("发出申请前转入后台，恢复后也不能补发", async () => {
  const { fetcher, document } = setup();
  fetcher.mockImplementationOnce(async () => {
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    document.hidden = false;
    return Response.json(profile);
  });
  await expect(send()).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledOnce();
});

test("本人与目标都核对通过，只发送一次", async () => {
  const { fetcher } = setup();
  fetcher
    .mockResolvedValueOnce(Response.json(profile))
    .mockResolvedValueOnce(Response.json({ id: editor }))
    .mockResolvedValueOnce(
      Response.json({ id: randomUUID(), status: "pending", already_sent: false }),
    );
  expect((await send()).tab).toBe("outgoing");
  expect(fetcher.mock.calls.map(([, options]) => options?.method)).toEqual(["GET", "GET", "POST"]);
});
