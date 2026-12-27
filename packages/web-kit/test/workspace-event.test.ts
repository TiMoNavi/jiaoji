import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { EventSummary } from "@jiaoji/schema";
import type { Session } from "../src/lib/session";
import { workspaceEvent } from "../src/components/flow/workspace-event";

const workshop = (title: string): EventSummary => ({
  id: randomUUID(),
  status: "published",
  code: "PAPER4",
  title,
  starts_at: null,
  ends_at: null,
  location: "折纸大厅",
  role: "member",
  state: "active",
  member_count: 3,
});
const first = workshop("纸桥工坊");
const second = workshop("纸船交流会");
const account = { id: randomUUID(), handle: "yimu", display_name: "一木", status: "active" };
const events = { joined: [first, second], organized: [] };
const session: Session = { state: "signed-in", account, events };
const assistant = { eventId: second.id, userId: account.id };
const selected = { current: "find" as const, assistant };

it("多场助手按已核对的场次显示，不取默认场，结束后回顾仍用原场", () => {
  expect(workspaceEvent(session, selected)).toBe(second);
  const ended = { ...second, ends_at: "2020-04-05T12:00:00Z" };
  expect(
    workspaceEvent({ ...session, events: { ...events, joined: [first, ended] } }, selected),
  ).toBe(ended);
  expect(workspaceEvent(session, { current: "inbox" })).toBe(first);
});
it("助手核对中、加载失败、换账号或退出场次时不借用其余活动", () => {
  for (const value of [
    { state: "loading" },
    { state: "error", message: "加载失败" },
    { state: "anonymous" },
  ] as const)
    expect(workspaceEvent(value, selected)).toBeNull();
  expect(workspaceEvent(session, { current: "find" })).toBeNull();
  const wrong = { ...account, id: randomUUID() };
  expect(workspaceEvent({ ...session, account: wrong }, selected)).toBeNull();
  for (const joined of [[first], [first, { ...second, state: "pending" as const }]])
    expect(workspaceEvent({ ...session, events: { ...events, joined } }, selected)).toBeNull();
});
it("访谈保留通用模式和指定活动", () => {
  expect(workspaceEvent(session, { current: "chat", interview: { event: null } })).toBeNull();
  expect(workspaceEvent(session, { current: "chat", interview: { event: second } })).toBe(second);
});
