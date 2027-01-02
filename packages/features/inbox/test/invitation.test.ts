import { afterEach, expect, test, vi } from "vitest";
import { invitationSource, readInvitation } from "../src/invitation";
import type { Row } from "../src/rows";
import { watchInvitation } from "../src/invitation-card";

const eventId = "b71927a3-5060-4c74-aba0-a53fe14a3444";
const id = "e26371e9-56b7-453d-b232-7164f923e657";
const peer = "1e57baeb-ff74-405e-a750-35545cbc1ea9";
const rec = "9eafaa91-f22c-49f1-9a90-b16095c442d7";
const item = {
  id,
  event_id: eventId,
  requesterId: peer,
  recommendation_id: rec,
  message: null,
  avatar_url: null,
  status: "pending",
  createdAt: "2031-09-16T01:00:00.000Z",
};
const row: Row = { id, item, state: "pending", name: "虚构甲" };
const source = invitationSource(row)!;
const signal = new AbortController().signal;
const detail = {
  brief: { id: peer, name: "虚构甲", reason: "都做过地图" },
  card: {
    tagline: "步行爱好者",
    identity: ["地图设计师", "邮箱 demo@example.test"],
    work: ["无障碍路线", "https://example.test", "加我：ＶＸｓａｍｐｌｅ"],
    offers: ["配色", "微信号 test"],
    needs: ["一起试走的人", "［联系方式已隐藏］"],
  },
  page: { owner: { private: "不显示" } },
  facts: ["未授权事实"],
};
afterEach(() => vi.unstubAllGlobals());
function answer(response: Response) {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", request);
  return request;
}

test("按接收人和原来信重新取本场卡片，不沿用发件人的推荐号", async () => {
  const request = answer(Response.json(detail));
  expect(await readInvitation(source, signal)).toEqual({
    tagline: "步行爱好者",
    identity: ["地图设计师"],
    work: ["无障碍路线"],
    offers: ["配色"],
    needs: ["一起试走的人"],
    reason: "都做过地图",
    topics: [],
  });
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][0]).toBe(
    "/api/match/people/" + peer + "?event_id=" + eventId + "&grant_id=" + id,
  );
  expect(request.mock.calls[0][1]).toMatchObject({ method: "GET", cache: "no-store" });
});
test("没有同场权限时仅保留来信，不能改用推荐号或任意对话兜底", async () => {
  const request = answer(Response.json({ error: { code: "not_found" } }, { status: 404 }));
  await expect(readInvitation(source, signal)).rejects.toMatchObject({ code: "not_found" });
  expect(request).toHaveBeenCalledOnce();
  expect(invitationSource({ ...row, id: rec })).toBeUndefined();
  for (const missing of [{ event_id: "" }, { requesterId: undefined }, { status: "revoked" }]) {
    expect(invitationSource({ ...row, item: { ...item, ...missing } })).toBeUndefined();
  }
});
test("来信不能使用另一个人或关联推荐号的理由", async () => {
  for (const extra of [{ id: rec }, { recommendation_id: rec }]) {
    answer(Response.json({ ...detail, brief: { ...detail.brief, ...extra } }));
    await expect(readInvitation(source, signal)).rejects.toMatchObject({ code: "forbidden" });
  }
});
test("即使接口误带邮箱或隐藏标记，也不展示或拿事实补齐", async () => {
  for (const reason of ["邮箱 demo@example.test", "［联系方式已隐藏］", "www.example.test"]) {
    answer(Response.json({ ...detail, brief: { ...detail.brief, reason }, card: null }));
    const view = await readInvitation(source, signal);
    expect(view).toMatchObject({ reason: "", work: [], topics: [] });
    expect(Object.keys(view)).not.toContain("page");
  }
});
test("本人发出后补句，只用本人可见的做过的事开口", async () => {
  const sent = invitationSource({ ...row, state: "sent", item: { ...item, targetId: peer } })!;
  const request = answer(
    Response.json({ ...detail, brief: { ...detail.brief, recommendation_id: rec } }),
  );
  expect((await readInvitation(sent, signal)).topics).toEqual(["无障碍路线"]);
  expect(request.mock.calls[0][0]).toBe(
    "/api/match/people/" + peer + "?event_id=" + eventId + "&recommendation_id=" + rec,
  );
});
test("换人或隐藏页面后不再接受晚到的卡片", async () => {
  const control = new AbortController();
  answer(Response.json(detail));
  const reading = readInvitation(source, control.signal);
  control.abort();
  await expect(reading).rejects.toThrow();
});

function invitationMonitor() {
  let enter!: (entries: { isIntersecting: boolean }[]) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof enter) {
        enter = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  const node = { style: {}, offsetHeight: 144 };
  const show = vi.fn();
  const close = watchInvitation(node as unknown as HTMLElement, source, show);
  return {
    node,
    show,
    close,
    move: (...flags: boolean[]) => enter(flags.map((isIntersecting) => ({ isIntersecting }))),
  };
}

test("申请卡片滑走清除身份和经历，滑回等待同场授权期间不展示，拒绝后也不恢复", async () => {
  const request = answer(Response.json(detail));
  let reply!: (response: Response) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      reply = resolve;
    }),
  );
  const view = invitationMonitor();
  try {
    view.move(true);
    await vi.waitFor(() =>
      expect(view.show).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: expect.objectContaining({ identity: ["地图设计师"] }) }),
      ),
    );
    view.move(false, true);
    expect(view.node.style).toMatchObject({ minHeight: "144px" });
    expect(view.show).toHaveBeenLastCalledWith();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    reply(Response.json({ error: { code: "forbidden" } }, { status: 403 }));
    await vi.waitFor(() =>
      expect(view.show).toHaveBeenLastCalledWith({ key: source.path, retry: false }),
    );
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    view.close();
  }
});
