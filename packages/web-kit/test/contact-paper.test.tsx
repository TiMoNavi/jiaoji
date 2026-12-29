import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProfileData, type ProfileContactSection } from "@jiaoji/schema";
import { ProfilePaper } from "../src/profile/profile-paper";
import { liveContact, loadedContactImages } from "../src/profile/contact-paper";
import { applicationPeer, maskedItems, readPanel } from "../src/profile/contact-access";
import { originalReason, performContact, copyItem } from "../src/profile/contact-actions";
import { DisconnectDialog, lockedHint } from "../src/profile/contact-bar";
import { landingFor } from "../src/lib/session";
const page = { surface: { handle: "pencil" }, version: 3, owner: false };
const eventId = randomUUID();
const targetId = randomUUID();
const viewer = randomUUID();
const grant = randomUUID();
const ticket = "fictional-ticket-123";
const value = "a@example.test";
const panel: ProfileContactSection = {
  state: "friend",
  grant_id: grant,
  viewer_id: viewer,
  peer_id: targetId,
  event_id: eventId,
  pub_no: 3,
  items: [
    { kind: "wechat", ticket },
    { kind: "email", label: "", value },
  ],
};
const available: ProfileContactSection = {
  ...panel,
  state: "available",
  grant_id: undefined,
  items: maskedItems(panel),
};
const signal = new AbortController().signal;
const actions = { copy: vi.fn(), failed: vi.fn(), hint: vi.fn() };
const fetch = vi.fn<typeof globalThis.fetch>();
beforeEach(() => {
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("fetch", fetch);
});
afterEach(() => {
  fetch.mockReset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function render(items: ProfileContactSection["items"]) {
  const profile = ProfileData.parse({
    schemaVersion: 2,
    owner: { displayName: "画地图的同学", handle: "pencil" },
    layout: { template: "manual", blocks: [] },
    meta: { view: "event", publishedNo: 3 },
    facts: [],
  });
  return renderToStaticMarkup(
    <ProfilePaper
      profile={profile}
      eventId={eventId}
      liveContact={liveContact(page.surface, items, actions)}
    />,
  );
}

it("未获授权的原版联系栏无文字值、真图和地址，开放后复用标题、头像和文字行", () => {
  const locked = render(available.items);
  const clear = render(panel.items);
  for (const html of [locked, clear]) {
    expect(html).toContain('id="contact"');
    expect(html).toContain("/avatars/default-square.png");
    expect(html).toContain('class="contact-links"');
    expect(html).toContain("微信二维码");
  }
  expect(locked).toContain("邮箱：同意后可看");
  expect(locked).not.toMatch(/ticket=|contacts\/images|example.test/);
  expect(clear).toContain("放大微信二维码");
  expect(clear).toContain("邮箱：" + value);
  expect(clear).toContain("/api/profiles/pencil/contacts/images/wechat?ticket=" + ticket);
  expect(render([])).not.toMatch(/class="qr-list"|同意后可看|class="contact-links"/);
  expect(maskedItems({ ...panel, state: "self" })).toEqual([]);
});

function codeElement(src: string, preview = false) {
  return Object.assign(new EventTarget(), {
    complete: true,
    naturalWidth: 92,
    getAttribute: () => src,
    classList: { contains: (name: string) => !preview && name === "qr-image" },
  });
}

it("只有当前阅读区内全部凭据对应的图片加载成功才恢复补查资格，排除头像、旧图和坏预览", () => {
  const surface = page.surface;
  const second = "second-code-ticket";
  const both: ProfileContactSection = {
    ...panel,
    items: [...panel.items, { kind: "social", ticket: second }],
  };
  const src = "/api/profiles/pencil/contacts/images/wechat?ticket=" + ticket;
  const first = codeElement(src);
  const another = codeElement("/api/profiles/pencil/contacts/images/social?ticket=" + second);
  const preview = codeElement(src, true);
  const images = [first, another];
  const root = { querySelectorAll: () => images } as unknown as HTMLElement;
  const loaded = (target: EventTarget) => loadedContactImages(root, target, surface, both);
  expect(loaded(first)).toBe(true);
  expect(loaded(new EventTarget())).toBe(false);
  expect(loadedContactImages(root, first, { handle: "another" }, both)).toBe(false);
  another.complete = false;
  expect(loaded(first)).toBe(false);
  another.complete = true;
  another.naturalWidth = 0;
  expect(loaded(first)).toBe(false);
  another.naturalWidth = 92;
  images.push(preview);
  preview.complete = false;
  expect(loaded(first)).toBe(false);
  preview.complete = true;
  expect(loaded(preview)).toBe(true);
  images[1] = codeElement(src + "-expired");
  expect(loaded(first)).toBe(false);
  images.length = 0;
  expect(loaded(first)).toBe(false);
});

it("访问者状态逐项说明，登录后可回原主页，解除前说明已保存的收不回来", () => {
  expect(lockedHint("guest", "乔木")).toBe("登录后可以申请查看");
  expect(lockedHint("different", "乔木")).toBe("参加同一场活动后，可以申请");
  expect(lockedHint("available", "乔木")).toBe("乔木同意后可以查看");
  expect(lockedHint("outgoing", "乔木")).toBe("已申请，乔木同意后可以查看");
  expect(lockedHint("incoming", "乔木")).toBe("你同意后，双方都能查看");
  expect(landingFor("/p/pencil")).toBe("/p/pencil");
  const html = renderToStaticMarkup(
    <DisconnectDialog name="乔木" confirm={vi.fn()} cancel={vi.fn()} />,
  );
  expect(html).toContain("对方已经存下来的收不回来");
});

it("直接从已核对的主页申请保留来源，有原推荐则必须使用原号，拒绝换场和换人", () => {
  const peer = { eventId, targetId, recommendationId: randomUUID() };
  expect(applicationPeer(page, available)).toEqual({ eventId, targetId, origin: "profile" });
  expect(applicationPeer({ ...page, peer }, available)).toEqual(peer);
  expect(() =>
    applicationPeer({ ...page, peer: { ...peer, eventId: randomUUID() } }, available),
  ).toThrow();
  expect(() =>
    applicationPeer({ ...page, peer: { ...peer, targetId: randomUUID() } }, available),
  ).toThrow();
  expect(() => applicationPeer(page, panel)).toThrow();
});

it("版本、身份及来信授权不匹配时，不给出联系方式，也不提交解除", async () => {
  for (const invalid of [{ pub_no: 1 }, { viewer_id: randomUUID() }, { grant_id: randomUUID() }]) {
    fetch.mockResolvedValueOnce(Response.json({ ...panel, ...invalid }));
    await expect(
      performContact(page, { panel, signal }, { action: "disconnect" }),
    ).rejects.toThrow();
  }
  fetch.mockResolvedValueOnce(Response.json({ ...panel, state: "guest" }));
  await expect(readPanel(page, signal)).rejects.toThrow();
  expect(fetch.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
});

it.each(["append", "withdraw", "accepted", "ignored", "disconnect"] as const)(
  "核对身份、授权与方向后才提交 %s",
  async (action) => {
    const state =
      action === "disconnect"
        ? "friend"
        : action === "append" || action === "withdraw"
          ? "outgoing"
          : "incoming";
    const active: ProfileContactSection = { ...panel, state };
    const status = action === "withdraw" ? "revoked" : action === "append" ? "pending" : action;
    fetch
      .mockResolvedValueOnce(Response.json(active))
      .mockResolvedValueOnce(Response.json({ id: grant, status }));
    const message = "想一起走走看";
    await performContact(
      page,
      { panel: active, signal },
      action === "append" ? { action, message } : { action },
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = fetch.mock.calls[1];
    if (action === "disconnect") {
      expect(url).toBe("/api/contacts/friends/" + grant);
      expect(init?.method).toBe("DELETE");
    } else {
      expect(url).toBe("/api/contacts/requests/" + grant);
      expect(JSON.parse(String(init?.body))).toEqual(
        action === "append"
          ? { action, message }
          : action === "withdraw"
            ? { action }
            : { decision: action },
      );
    }
  },
);

it("直接申请不带推荐编号，补句次数用最新授权核对", async () => {
  const message = "请教画图的方法";
  const requestId = randomUUID();
  fetch
    .mockResolvedValueOnce(Response.json(available))
    .mockResolvedValueOnce(Response.json({ id: grant, status: "pending", already_sent: false }));
  await performContact(page, { panel: available, signal }, { action: "send", message, requestId });
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({
    event_id: eventId,
    target_id: targetId,
    message,
    request_id: requestId,
  });
  const outgoing = { ...panel, state: "outgoing" as const, supplemented: true };
  fetch.mockResolvedValueOnce(Response.json(outgoing));
  await expect(
    performContact(page, { panel: outgoing, signal }, { action: "append", message }),
  ).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("原话失败后同一份来信可重试，错场、错人、重复记录不采用", async () => {
  const incoming = { ...panel, state: "incoming" as const };
  const row = {
    id: grant,
    event_id: eventId,
    targetId: viewer,
    requesterId: targetId,
    status: "pending",
    message: "聊聊画图",
  };
  const current = { panel: incoming, signal };
  for (const entries of [
    [],
    [row, row],
    [{ ...row, event_id: randomUUID() }],
    [{ ...row, targetId: randomUUID() }],
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ incoming: entries, outgoing: [], contacts: [] }));
    await expect(originalReason(current)).rejects.toThrow();
  }
  fetch.mockResolvedValueOnce(Response.json({ incoming: [row], outgoing: [], contacts: [] }));
  await expect(originalReason(current)).resolves.toBe(row.message);
});

it("复制前复核原值，先撤权或修改后不能再复制", async () => {
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  fetch.mockResolvedValueOnce(Response.json(panel)).mockResolvedValueOnce(Response.json(available));
  const copy = () => copyItem(page, { panel, signal }, panel.items[1]);
  await expect(copy()).resolves.toBe("已复制");
  await expect(copy()).resolves.toBe("请重新打开");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(value);
});

it("旧版未提供补句标志的来信可以读到本次原话，两边都有值时必须相符", async () => {
  const item = {
    id: grant,
    event_id: eventId,
    targetId: viewer,
    requesterId: targetId,
    status: "pending",
    message: "原话\n补充",
    supplemented: true,
  };
  for (const supplemented of [undefined, true, false]) {
    fetch.mockResolvedValueOnce(Response.json({ incoming: [item], outgoing: [], contacts: [] }));
    const pending = originalReason({
      panel: { ...panel, state: "incoming", supplemented },
      signal,
    });
    if (supplemented === false) await expect(pending).rejects.toThrow("变化");
    else await expect(pending).resolves.toBe(item.message);
  }
});
