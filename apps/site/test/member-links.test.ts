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

it("未发布画像仍可使用活动问答，关闭、缺失或结束时不新开问答", () => {
  const empty = {
    ...home,
    profile: { action: "start" },
    assistants: { activity: true, people: false },
    recommend: { state: "locked", via: "team" },
  } as MemberHome;
  expect(external(empty, "ask")).toBe(`/find?event=${event}&mode=activity`);
  expect(external(empty, "recommend")).toBe(`/chat?from=find&event=${event}&via=team`);
  expect(external(empty, "profile")).toBe(`/chat?event=${event}`);
  for (const assistants of [null, { activity: false, people: true }]) {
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
