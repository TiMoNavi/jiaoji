import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  ApplicationDraftInput,
  ApplicationTopics,
  ContactReader,
  CONTACT_INTERNAL,
  ContactCodeChange,
  ContactSectionItem,
  ProfileContactSection,
} from "../src";

const owner = randomUUID(),
  viewer = randomUUID(),
  event = randomUUID();
const guest = { state: "guest", pub_no: 1, items: [{ kind: "wechat" }, { kind: "phone" }] };

it("未登录公开页只接收种类，不带用户编号、图片、号码或标签", () => {
  expect(ProfileContactSection.parse(guest)).toEqual(guest);
  for (const item of [
    { kind: "phone", label: "隐藏", value: "编号" },
    { kind: "wechat", ticket: randomUUID() },
    { kind: "social", url: "/image" },
    { kind: "email", label: "自定义" },
  ])
    expect(ProfileContactSection.safeParse({ ...guest, items: [item] }).success).toBe(false);
  for (const extra of [
    { viewer_id: viewer },
    { peer_id: owner },
    { event_id: event },
    { grant_id: randomUUID() },
  ])
    expect(ProfileContactSection.safeParse({ ...guest, ...extra }).success).toBe(false);
});

it("只有已获准的二维码可以取得读取凭据，文字没有这一项", () => {
  for (const kind of ["wechat", "social"]) {
    expect(ContactSectionItem.safeParse({ kind, ticket: randomUUID() }).success).toBe(true);
    expect(
      ContactSectionItem.safeParse({ kind, ticket: "https://outside.invalid/code" }).success,
    ).toBe(false);
  }
  expect(ContactSectionItem.safeParse({ kind: "phone", ticket: randomUUID() }).success).toBe(false);
  const body = { audience: "owner", revision: "v1", expected_user_id: owner };
  expect(ContactCodeChange.parse(body)).toEqual(body);
  expect(ContactCodeChange.safeParse({ ...body, audience: "public" }).success).toBe(false);
});

it("读联系信息需绑定当前发布版，入口和无效账号不能混用", () => {
  const ref = { viewer_id: viewer, owner_id: owner, pub_no: 2, handle: "qingmu" };
  expect(ContactReader.parse(ref)).toEqual(ref);
  for (const extra of [
    { pub_no: undefined },
    { pub_no: 0 },
    { handle: "../other" },
    { handle: undefined },
  ])
    expect(ContactReader.safeParse({ ...ref, ...extra }).success).toBe(false);
  expect(ProfileContactSection.safeParse({ ...guest, state: "different" }).success).toBe(false);
});

it("同场申请、收到的申请和好友分别绑定本场与本次授权", () => {
  const base = { ...guest, state: "available", viewer_id: viewer, peer_id: owner };
  expect(ProfileContactSection.safeParse(base).success).toBe(false);
  expect(ProfileContactSection.safeParse({ ...base, event_id: event }).success).toBe(true);
  for (const state of ["incoming", "outgoing", "friend"]) {
    expect(ProfileContactSection.safeParse({ ...base, state, event_id: event }).success).toBe(
      false,
    );
    expect(
      ProfileContactSection.safeParse({ ...base, state, event_id: event, grant_id: randomUUID() })
        .success,
    ).toBe(true);
  }
});

it("联系页最终复核只携带身份、入口与版本，网页拿不到内部复核值", () => {
  const check = CONTACT_INTERNAL.confirmRead;
  const pair = { viewer_id: viewer, owner_id: owner, revision: "current" };
  expect(check.input.parse(pair)).toEqual(pair);
  for (const change of [
    { viewer_id: null },
    { revision: "" },
    { revision: undefined },
    { value: "隐藏" },
  ])
    expect(check.input.safeParse({ ...pair, ...change }).success).toBe(false);
  expect(check.output.safeParse({ valid: true, items: [] }).success).toBe(false);
  const { pub_no, ...panel } = guest;
  const internal = CONTACT_INTERNAL.contactSection.output.parse({
    ...panel,
    revision: "reader-only",
  });
  expect(ProfileContactSection.safeParse({ ...internal, pub_no }).success).toBe(false);
});

it("话题和版本成对传递，直接从主页发起也必须指明一场活动", () => {
  const ref = {
    event_id: event,
    target_id: owner,
    origin: "profile",
    topic: "hello",
    revision: "rev",
  };
  expect(ApplicationDraftInput.parse(ref)).toEqual(ref);
  for (const bad of [
    { event_id: undefined },
    { revision: undefined },
    { topic: "自由输入" },
    { recommendation_id: randomUUID() },
    { mine: "自填" },
  ])
    expect(ApplicationDraftInput.safeParse({ ...ref, ...bad }).success).toBe(false);
  const hello = { kind: "hello", label: "只是想认识一下" };
  const data = { revision: "rev", items: [hello], automatic: null };
  expect(ApplicationTopics.parse(data)).toEqual(data);
  for (const bad of [{ automatic: "hello" }, { automatic: "mine" }, { items: [hello, hello] }])
    expect(ApplicationTopics.safeParse({ ...data, ...bad }).success).toBe(false);
});
