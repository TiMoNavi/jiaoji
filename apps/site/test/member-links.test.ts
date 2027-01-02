import { randomUUID } from "node:crypto";
import type { MemberHome } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { external } from "../../../packages/features/event/src/member/navigation";

const event = randomUUID();
const home = {
  event_id: event,
  ended: false,
  profile: { action: "page" },
  recommend: { state: "available", via: "discover" },
  assistants: { activity: true, people: true },
} as MemberHome;

it("画像、找人及收件通知各自保留本场", () => {
  expect(external(home, "profile")).toBe(`/me?event=${event}`);
  expect(external(home, "ask")).toBe(`/find?event=${event}`);
  expect(external(home, "recommend")).toBe(`/discover?event=${event}&via=discover`);
  const grant = randomUUID();
  expect(external(home, "inbox", grant)).toBe(`/inbox?event_id=${event}&grant_id=${grant}`);
  expect(external(home, "inbox")).toBe(`/inbox?event_id=${event}`);
});

it("活动后的推荐回顾和交换联系方式分开", () => {
  const ended = {
    ...home,
    ended: true,
    recommend: { ...home.recommend, state: "history", via: "history" },
  } as MemberHome;
  expect(external(ended, "recommend")).toBe(`/discover?event=${event}&via=history`);
  expect(external(ended, "ask")).toBeNull();
});

it("未发布画像仍能进本场活动助手问日程，找人先去做画像", () => {
  const empty = {
    ...home,
    profile: { action: "start" },
    assistants: { activity: true, people: false },
    recommend: { state: "locked", via: "team" },
  } as MemberHome;
  expect(external(empty, "ask")).toBe(`/find?event=${event}`);
  expect(external(empty, "recommend")).toBe(`/chat?from=find&event=${event}&via=team`);
  expect(external(empty, "profile")).toBe(`/chat?event=${event}`);
});

it("只开放找人时仍能进本场助手，提前回顾时只保留开放的活动问答", () => {
  const other = randomUUID();
  const peopleOnly = { ...home, event_id: other, assistants: { activity: false, people: true } };
  expect(external(peopleOnly, "ask")).toBe(`/find?event=${other}`);
  const review = { ...home.recommend, state: "history" as const, via: "history" as const };
  expect(external({ ...peopleOnly, recommend: review }, "ask")).toBeNull();
  expect(external({ ...home, recommend: review }, "ask")).toBe(`/find?event=${event}`);
});

it("助手全部关闭或权限未知时收起入口", () => {
  for (const assistants of [null, { activity: false, people: false }]) {
    expect(external({ ...home, assistants }, "ask")).toBeNull();
  }
});

it("活动主页先看卡片，旧对话入口在补画像后也回本场刷卡", () => {
  const recommend = { ...home.recommend, via: "talk" as const };
  expect(external({ ...home, recommend }, "recommend")).toBe(
    `/discover?event=${event}&via=discover`,
  );
  const locked = { ...recommend, state: "locked" as const };
  expect(external({ ...home, recommend: locked }, "recommend")).toBe(
    `/chat?from=find&event=${event}&via=discover`,
  );
});
