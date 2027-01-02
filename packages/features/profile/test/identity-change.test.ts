import { afterEach, expect, it, vi } from "vitest";
import type { MyHome } from "@jiaoji/schema";
import { saveIdentity } from "../src/home/identity-change";

const home: MyHome = {
  id: "2f768fe0-119a-41ca-86a0-752a23a3b739",
  handle: "brook",
  display_name: "河岸",
  has_avatar: false,
  avatar_version: null,
  providers: [],
  created_at: "2030-01-01T00:00:00Z",
  public_page: true,
  share_path: "/p/brook",
  profile_published_at: "2031-01-01T00:00:00Z",
};

afterEach(() => vi.unstubAllGlobals());

function replies(...responses: Response[]) {
  const send = vi.fn(async (_path: string, options: RequestInit) => {
    expect(options.signal).toBeInstanceOf(AbortSignal);
    const reply = responses.shift();
    if (!reply) throw Error("意外请求");
    return reply;
  });
  vi.stubGlobal("fetch", send);
  return send;
}

it.each(["", "m", "river--bank", "a-", "river!"])(
  "地址不合法时先留在编辑页，不改昵称 [%s]",
  async (handle) => {
    const send = replies();
    const apply = vi.fn();
    await expect(saveIdentity(home, "晴川", handle, apply)).rejects.toThrow("主页地址");
    expect(send).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  },
);

it("名称保存后地址冲突，明确提示已保存的部分，改地址只重送剩下的修改", async () => {
  const named = { ...home, display_name: "晴川" };
  const changed = { ...named, handle: "river-bank", share_path: "/p/river-bank" };
  const send = replies(
    Response.json(named),
    Response.json({ error: { code: "conflict", message: "该主页地址已被占用" } }, { status: 409 }),
    Response.json({ id: home.id, handle: changed.handle }),
    Response.json(changed),
  );
  const apply = vi.fn();
  await expect(saveIdentity(home, " 晴川 ", "river", apply)).rejects.toThrow(
    /昵称已保存.*地址已被占用/u,
  );
  expect(apply).toHaveBeenLastCalledWith(named);
  await saveIdentity(named, "晴川", "River-Bank", apply);
  expect(apply).toHaveBeenLastCalledWith(changed);
  expect(send.mock.calls.map(([path, init]) => [path, init.method])).toEqual([
    ["/api/me", "PATCH"],
    ["/api/account/handle", "PATCH"],
    ["/api/account/handle", "PATCH"],
    ["/api/me", "GET"],
  ]);
  expect(JSON.parse(String(send.mock.calls[2][1].body))).toEqual({ handle: "river-bank" });
});

it("地址已保存但主页重读失败时收起旧链接，提醒刷新", async () => {
  replies(Response.json({ id: home.id, handle: "map-walk" }), new Response(null, { status: 503 }));
  const apply = vi.fn();
  await expect(saveIdentity(home, "河岸", "map-walk", apply)).rejects.toThrow(
    /主页地址已保存.*刷新/u,
  );
  expect(apply).toHaveBeenLastCalledWith(
    expect.objectContaining({ handle: "map-walk", share_path: null }),
  );
});

it("未公开的账号改地址不能生成分享入口", async () => {
  const changed = { ...home, handle: "east-bank", public_page: false, share_path: null };
  const apply = vi.fn();
  replies(Response.json({ id: home.id, handle: changed.handle }), Response.json(changed));
  await saveIdentity(
    { ...home, public_page: false, share_path: null },
    home.display_name,
    changed.handle,
    apply,
  );
  for (const [update] of apply.mock.calls) expect(update.share_path).toBeNull();
});

it("无修改不提交，不接收与当前账号不一致的资料", async () => {
  const send = replies(Response.json({ ...home, id: "a248dca6-276d-486d-9527-a00c38d4b017" }));
  const apply = vi.fn();
  await saveIdentity(home, " 河岸 ", "Brook", apply);
  expect(send).not.toHaveBeenCalled();
  await expect(saveIdentity(home, "晴川", "brook", apply)).rejects.toThrow(/刷新/u);
  expect(apply).not.toHaveBeenCalled();
});
