import { afterEach, expect, it, vi } from "vitest";
import { draftShareData, visitorData } from "../src/public-data";
import {
  anonymousShare,
  currentDetails,
  readDetails,
  shareAddress,
  shareContacts,
} from "../src/export/details";
import { defaultShareChoices } from "../src/export/options";
import { saveCardImage } from "../src/save-card";

const updatedAt = "2031-01-18T02:15:00.000Z";
const home = {
  id: "bfd3c668-59d0-4958-bf7c-84ed15b7c99a",
  handle: "linhe",
  display_name: "本人私藏昵称",
  created_at: updatedAt,
  providers: [],
  has_avatar: false,
  avatar_version: null,
  public_page: true,
  share_path: "/p/linhe",
  profile_published_at: updatedAt,
};
const place = "https://example.invalid";
const source = { handle: "linhe", updatedAt, publishedNo: 3 };
const channel = {
  id: "ec379904-b010-4944-9a5a-c97c403304a1",
  kind: "wechat_id",
  value: "sample_demo",
  audience: "connected",
  label: "备注不展示",
};
const personal = {
  ...channel,
  id: "b88f667e-82f1-47aa-9724-d96536d90fc4",
  audience: "owner",
  value: "owner_demo",
};
function page() {
  const facts = [
    { id: "f_aBcDeFGh", block: "cover", data: { headline: "用地图记录街巷" } },
    { id: "f_aBcDeFGi", block: "about", data: { kind: "bio", text: "私密草稿" }, status: "draft" },
    { id: "f_aBcDeFGj", block: "purpose", data: { statement: "本场的需要" } },
    { id: "f_aBcDeFGk", block: "offers", data: { title: "微信号：other_demo" } },
    { id: "f_aBcDeFGn", block: "offers", data: { title: "私藏笔记" }, audience: "owner" },
    { id: "f_aBcDeFGm", block: "offers", data: { title: "找摄影师" }, role: "seek" },
  ].map((entry) => ({
    text: "示例",
    status: "confirmed",
    source: { kind: "withheld" },
    role: "identity",
    ...entry,
  }));
  const blocks = facts.map(({ id, block }, index) => ({
    id: "b_ABCDE" + (2 + index),
    type: block,
    factIds: [id],
  }));
  return {
    schemaVersion: 2,
    owner: { handle: home.handle, displayName: "林禾" },
    layout: { template: "manual", blocks },
    facts,
    meta: { view: "anyone", publishedNo: 3, updatedAt },
  };
}

const signal = new AbortController().signal;

function fixtures() {
  const live = { owner: { ...home }, profile: page(), items: [{ ...channel }, personal] };
  const requests = vi.fn(async (path: string) => {
    if (path === "/api/me") return Response.json(live.owner);
    if (path === "/api/me/contacts") return Response.json({ items: live.items });
    if (path === "/api/profiles/linhe/page")
      return Response.json({ viewer: "anyone", profile: live.profile });
    throw new Error("未识别的请求");
  });
  vi.stubGlobal("window", { location: { origin: place } });
  vi.stubGlobal("fetch", requests);
  return { live, requests };
}
afterEach(() => vi.unstubAllGlobals());

it("二维码只指向匿名主页，地址不带当前活动或个人字段，重复的查询参数也不能恢复登录视角", () => {
  expect(shareAddress(home.handle, place + "/me?event=demo#contacts")).toBe(
    place + "/p/linhe?view=share",
  );
  expect(anonymousShare("?view=member&view=share")).toBe(true);
  expect(anonymousShare("?view=member")).toBe(false);
  expect(() => shareAddress("../me", place)).toThrow();
  expect(() => shareAddress("linhe", "file:///tmp")).toThrow();
});

it("带上已设置可交换的文字渠道，排除本人私藏项、备注、重复项和无效资料", () => {
  const email = { ...channel, audience: "event", kind: "email", value: "demo@example.invalid" };
  expect(shareContacts([personal, channel, { ...channel, audience: "public" }, email])).toEqual([
    { kind: channel.kind, value: channel.value },
    { kind: email.kind, value: email.value },
  ]);
  expect(() => shareContacts([{ ...channel, audience: "unknown" }])).toThrow();
  expect(() => shareContacts([{ ...channel, value: "---" }])).toThrow();
});

it("草稿核对和发布后导出都过滤本场需要、本人私藏和联系方式，草稿不能当成成品", () => {
  const draft = { ...page(), meta: { view: "anyone", draftVersion: 1 } };
  expect(draftShareData(draft)?.facts.map((entry) => entry.block)).toEqual(["cover"]);
  expect(visitorData(draft)).toBeNull();
  expect(draftShareData({ ...draft, meta: { view: "owner" } })).toBeNull();
  expect(visitorData(page())?.facts.map((entry) => entry.block)).toEqual(["cover"]);
});

it.each([
  [true, true],
  [false, true],
  [true, false],
  [false, false],
])("联系方式 %s 与主页码 %s 独立，去掉联系方式即不读取", async (contacts, qr) => {
  const { requests } = fixtures();
  expect(defaultShareChoices).toEqual({ contacts: true, qr: true });
  const result = await readDetails(source, { contacts, qr }, signal);
  expect(result?.address).toEqual(qr ? place + "/p/linhe?view=share" : null);
  expect(result?.contacts).toEqual(contacts ? [{ kind: channel.kind, value: channel.value }] : []);
  expect(requests.mock.calls.some(([path]) => path === "/api/me/contacts")).toBe(contacts);
  expect(requests).toHaveBeenCalledWith(
    "/api/profiles/linhe/page",
    expect.objectContaining({ credentials: "omit", cache: "no-store" }),
  );
});

it("本人没有打开公开主页时不取联系方式，无法生成分享成品", async () => {
  const { live, requests } = fixtures();
  live.owner.public_page = false;
  expect(await readDetails(source, defaultShareChoices, signal)).toBeNull();
  expect(requests).not.toHaveBeenCalledWith("/api/me/contacts", expect.anything());
});

it("发送前重核身份、联系方式、权限与已发布版本，只发送已看过的原文件", async () => {
  const { live } = fixtures();
  const share = vi.fn();
  vi.stubGlobal("navigator", { share });
  const details = (await readDetails(source, defaultShareChoices, signal))!;
  const file = new File(["fixture"], "sample.png", { type: "image/png" });
  const send = () => saveCardImage({ file, details }, true, signal);
  expect(await send()).toBe("native");
  expect(share.mock.calls[0][0].files[0]).toBe(file);
  live.items[0].audience = "owner";
  expect(await send()).toBe("expired");
  live.items[0] = { ...channel, value: "changed_demo" };
  expect(await send()).toBe("expired");
  live.items[0] = { ...channel };
  live.owner.id = personal.id;
  expect(await send()).toBe("expired");
  live.owner = { ...home, public_page: false };
  expect(await send()).toBe("expired");
  live.owner = { ...home };
  live.profile.meta.publishedNo++;
  expect(await send()).toBe("expired");
  expect(share).toHaveBeenCalledTimes(1);
  expect(await currentDetails(details, signal)).toBe(false);
});
