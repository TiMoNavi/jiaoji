import { afterEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { ProfileData, Uuid } from "@jiaoji/schema";
import { publicShareCard } from "@jiaoji/feature-profile/profile-data";
import { publishProfile } from "@jiaoji/feature-profile/use-draft";
import { CONTACT_AUDIENCE_OPTIONS } from "@jiaoji/web-kit/lib/me";

const visitor = ProfileData.parse({
  schemaVersion: 2,
  owner: { displayName: "林禾", handle: "linhe" },
  layout: {
    template: "manual",
    blocks: [{ id: "b_ABCDEF", type: "cover", factIds: ["f_aBcDeFGh"] }],
  },
  facts: [
    {
      id: "f_aBcDeFGh",
      role: "identity",
      block: "cover",
      text: "用地图记录街巷",
      data: { headline: "用地图记录街巷", greeting: "你好" },
      status: "confirmed",
      source: { kind: "user_edit" },
    },
  ],
  meta: { view: "anyone" },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [false, true, false],
  [true, false, false],
  [true, true, true],
] as const)("本次选择 %s，服务端确认 %s 时允许公开 %s", async (choice, confirmed, visible) => {
  const accountId = randomUUID();
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      owner_id: accountId,
      public_page: confirmed,
      public_profile: visitor,
      published_no: 1,
      draft_version: 0,
    }),
  );
  vi.stubGlobal("fetch", request);
  const result = await publishProfile({
    accountId,
    draftVersion: 0,
    publicPage: choice,
  });
  expect(request.mock.calls[0]).toEqual([
    "/api/me/profile/publish",
    expect.objectContaining({ method: "POST" }),
  ]);
  const body = JSON.parse(String(request.mock.calls[0][1]?.body));
  expect(body).toEqual({
    owner_id: accountId,
    public_page: choice,
    draft_version: 0,
    request_id: Uuid.parse(body.request_id),
  });
  expect(result.public_page).toBe(visible);
  expect(result.public_profile).toEqual(visible ? visitor : null);
});

it("分享卡只用访客版，未公开、本人视图与缺主页地址时不提供分享", () => {
  const card = publicShareCard(visitor);
  expect(card?.path).toBe("/p/linhe");
  expect(card?.data.role).toBe("用地图记录街巷");
  expect(publicShareCard(null)).toBeNull();
  expect(publicShareCard({ ...visitor, meta: { view: "owner" } })).toBeNull();
  expect(publicShareCard({ ...visitor, owner: { displayName: "林禾" } })).toBeNull();
});

it("仅自己可见、仅同场、草稿和隐藏栏目都不能进分享图", () => {
  const source = structuredClone(visitor);
  const fact = source.facts[0];
  const block = source.layout.blocks[0];
  for (const change of [
    { audience: "owner" as const },
    { status: "draft" as const },
    { eventId: "234a7cc0-9c7f-4692-b6e0-5e6f89e75a8e" },
  ]) {
    const image = publicShareCard({ ...source, facts: [{ ...fact, ...change }] });
    expect(image?.data.role).toBe("");
  }
  block.hidden = true;
  expect(publicShareCard(source)?.data.role).toBe("");
});

it("联系方式受众按条选择，包含互相同意后和仅自己可见", () => {
  expect(CONTACT_AUDIENCE_OPTIONS.map(({ value }) => value)).toEqual([
    "owner",
    "connected",
    "event",
    "public",
  ]);
});
type RequestBody = {
  owner_id: string;
  public_page: boolean;
  draft_version: number;
  request_id: string;
};

function server(respond: (body: RequestBody) => Response | Promise<Response>) {
  const sent: RequestBody[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(body);
    return respond(body);
  });
  return sent;
}

function saved(body: RequestBody, published = 1) {
  return Response.json({
    owner_id: body.owner_id,
    published_no: published,
    draft_version: body.draft_version,
    public_page: body.public_page,
    public_profile: body.public_page ? visitor : null,
  });
}

function session() {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  return values;
}

it("服务端已保存但响应丢失，同一选择重试只发布一次，确认成功后再点才建新版本", async () => {
  const data = session();
  const input = { accountId: randomUUID(), draftVersion: 7, publicPage: true };
  const versions = new Map<string, number>();
  let lost = true;
  const sent = server((body) => {
    if (!versions.has(body.request_id)) versions.set(body.request_id, versions.size + 1);
    if (lost) {
      lost = false;
      throw Error("模拟响应丢失");
    }
    return saved(body, versions.get(body.request_id));
  });
  await expect(publishProfile(input)).rejects.toThrow();
  expect(data.size).toBe(1);
  expect([...data.values()].join("")).not.toMatch(/林禾|用地图|public_profile/);
  expect((await publishProfile(input)).published_no).toBe(1);
  expect(sent[1]).toEqual(sent[0]);
  expect(data.size).toBe(0);
  expect((await publishProfile(input)).published_no).toBe(2);
  expect(sent[2].request_id).not.toEqual(sent[1].request_id);
  expect(versions.size).toBe(2);
});

it("重试只属于本人同一版和同一公开选择，改选、改稿、换账号均换编号", async () => {
  session();
  const base = { accountId: randomUUID(), draftVersion: 13, publicPage: false };
  const open = { ...base, publicPage: true };
  const edited = { ...open, draftVersion: 14 };
  const other = { ...edited, accountId: randomUUID() };
  const sent = server(() =>
    Response.json({ error: { code: "unavailable", message: "服务繁忙" } }, { status: 503 }),
  );
  for (const input of [base, open, edited, other, edited]) {
    await expect(publishProfile(input)).rejects.toThrow("服务繁忙");
  }
  expect(new Set(sent.slice(0, 4).map((item) => item.request_id)).size).toBe(4);
  expect(sent[4]).toEqual(sent[2]);
  expect(sent.map((item) => item.public_page)).toEqual([false, true, true, true, true]);
  expect(sent.map((item) => item.draft_version)).toEqual([13, 13, 14, 14, 14]);
});

it("没有加载本人或合法草稿版本时不发发布请求", async () => {
  const input = { accountId: randomUUID(), draftVersion: 0, publicPage: false };
  const sent = server(saved);
  for (const draftVersion of [undefined, -1, 1.5, Number.NaN]) {
    await expect(publishProfile({ ...input, draftVersion })).rejects.toThrow();
  }
  await expect(publishProfile({ ...input, accountId: undefined })).rejects.toThrow();
  expect(sent).toEqual([]);
});

it("换人后收到的旧响应不交付，不清掉新账号等待重试的操作", async () => {
  const storage = session();
  const first = { accountId: randomUUID(), draftVersion: 3, publicPage: true };
  const other = { ...first, accountId: randomUUID() };
  const controller = new AbortController();
  let finish!: () => void;
  let calls = 0;
  const sent = server((body) => {
    calls++;
    if (calls === 1)
      return new Promise<Response>((resolve) => {
        finish = () => resolve(saved(body));
      });
    if (calls === 2) throw Error("断线");
    return saved(body);
  });
  const previous = publishProfile(first, controller.signal);
  controller.abort();
  await expect(publishProfile(other)).rejects.toThrow();
  finish();
  await expect(previous).rejects.toThrow();
  expect(storage.size).toBeGreaterThan(0);
  await publishProfile(other);
  expect(sent[1]).toEqual(sent[2]);
  expect(sent[0].request_id).not.toEqual(sent[1].request_id);
});

it("明确过期的请求重试要换号，存储不可用时同一页面仍能重试未确认操作", async () => {
  vi.stubGlobal("sessionStorage", {
    getItem() {
      throw Error("禁止读取");
    },
    setItem() {
      throw Error("禁止存储");
    },
    removeItem() {
      throw Error("禁止移除");
    },
  });
  const input = { accountId: randomUUID(), draftVersion: 1, publicPage: false };
  let calls = 0;
  const sent = server((body) => {
    calls++;
    if (calls === 1) throw Error("网络超时");
    if (calls === 2)
      return Response.json({ error: { code: "conflict", message: "请求已过期" } }, { status: 409 });
    return saved(body);
  });
  await expect(publishProfile(input)).rejects.toThrow();
  await expect(publishProfile(input)).rejects.toThrow("请求已过期");
  await publishProfile(input);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[2].request_id).not.toBe(sent[1].request_id);
});

it("模拟超时信号和无确认内容的响应均保留编号，刷新后仍使用同一个编号", async () => {
  const storage = session();
  const input = { accountId: randomUUID(), draftVersion: 2, publicPage: false };
  const timeout = new AbortController();
  const timer = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(timeout.signal);
  let calls = 0;
  const sent = server((body) => {
    calls++;
    if (calls === 1) timeout.abort();
    if (calls === 2) return new Response(null, { status: 204 });
    return saved(body);
  });
  try {
    await expect(publishProfile(input)).rejects.toThrow("请求超时");
    expect(timer).toHaveBeenCalledWith(30000);
  } finally {
    timer.mockRestore();
  }
  vi.resetModules();
  const refreshed = await import("@jiaoji/feature-profile/use-draft");
  await expect(refreshed.publishProfile(input)).rejects.toThrow("未能确认");
  await refreshed.publishProfile(input);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[2]).toEqual(sent[0]);
  expect(storage.size).toBe(0);
});

it("损坏的本地记录不妨碍发布，无法挟带字段或替用户选择公开", async () => {
  const storage = session();
  const input = { accountId: randomUUID(), draftVersion: 4, publicPage: false };
  const sent = server(() => {
    throw Error("模拟中断");
  });
  await expect(publishProfile(input)).rejects.toThrow();
  const [key] = storage.keys();
  storage.set(key, JSON.stringify({ ...sent[0], public_page: true, unrelated: "不可携带" }));
  await expect(publishProfile(input)).rejects.toThrow();
  storage.set(key, "[");
  await expect(publishProfile(input)).rejects.toThrow();
  storage.set(key, JSON.stringify({ ...sent[0], request_id: "bad" }));
  await expect(publishProfile(input)).rejects.toThrow();
  expect(new Set(sent.map((body) => body.request_id)).size).toBe(4);
  for (const body of sent)
    expect(body).toEqual({
      owner_id: input.accountId,
      public_page: false,
      draft_version: 4,
      request_id: Uuid.parse(body.request_id),
    });
});
