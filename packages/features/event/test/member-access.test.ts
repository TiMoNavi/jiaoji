import { expect, it } from "vitest";
import type { MemberHome, PublicEvent } from "@jiaoji/schema";
import { assistantOpen, memberAccess } from "../src/member/access";
import { external } from "../src/member/navigation";

const event_id = "82c4ef64-0c13-4a8f-a000-85036e0bd118";
const viewer: NonNullable<PublicEvent["viewer"]> = {
  event_id,
  state: "active",
  role: "member",
  duties: ["admin"],
};

it("没有画像可从活动首页问日程，已发布仍在同一入口，关闭或结束时收回", () => {
  for (const people of [true, false]) {
    const home = { event_id, ended: false, assistants: { people, activity: true } } as MemberHome;
    expect(assistantOpen(home)).toBe(true);
    expect(external(home, "ask")).toBe("/find?event=" + event_id);
    home.ended = true;
    expect(external(home, "ask")).toBeNull();
  }
  const disabled = {
    event_id,
    ended: false,
    assistants: { people: false, activity: false },
  } as MemberHome;
  expect(external(disabled, "ask")).toBeNull();
});

it("管理员能退出本人报名，创建者无本人报名或活动意见，普通成员不显示管理", () => {
  expect(memberAccess(viewer)).toEqual({ participant: true, manager: true });
  expect(memberAccess({ ...viewer, role: "organizer", duties: [] })).toEqual({
    participant: false,
    manager: true,
  });
  expect(memberAccess({ ...viewer, duties: ["staff"] })).toEqual({
    participant: true,
    manager: false,
  });
  for (const state of ["left", "pending", "removed"] as const)
    expect(memberAccess({ ...viewer, state })).toEqual({ participant: false, manager: false });
  expect(memberAccess(null)).toEqual({ participant: false, manager: false });
});

it("交流反馈进入本场已连接，手动提前回顾只看联系人，不提前读取推荐记录", () => {
  const home = {
    event_id,
    ended: false,
    recommend: { via: "history", state: "history" },
  } as MemberHome;
  const inbox = "/inbox?event_id=" + event_id;
  expect(external(home, "connections")).toBe(inbox + "&tab=contacts");
  expect(external(home, "inbox")).toBe(inbox);
  expect(external(home, "recommend")).toBe(inbox + "&tab=contacts");
  home.assistants = { people: true, activity: false };
  expect(assistantOpen(home)).toBe(false);
  home.assistants.activity = true;
  expect(external(home, "ask")).toBe("/find?event=" + event_id);
  expect(external(home, "connections")).toBe(inbox + "&tab=contacts");
  home.ended = true;
  expect(external(home, "recommend")).toBe("/discover?event=" + event_id + "&via=history");
  expect(external(home, "connections")).toBe(inbox + "&tab=contacts");
  home.recommend.state = "locked";
  expect(external(home, "recommend")).toBe("/chat?from=find&event=" + event_id + "&via=history");
});
