import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { MemberHome } from "@jiaoji/schema";
import { Features } from "../../../packages/features/event/src/member/ports";

function review(activity: boolean) {
  const home = {
    event_id: randomUUID(),
    ended: false,
    profile: { title: "我的画像", state: "published" },
    assistants: { people: true, activity },
    recommend: { state: "history", via: "history" },
  } as MemberHome;
  return renderToStaticMarkup(<Features home={home} open={vi.fn()} />);
}

it("提前回顾保留本场联系人，活动助手仍在我的画像旁边", () => {
  const html = review(true);
  expect(html).toMatch(/我的画像.*活动助手.*问活动.*本场联系人.*看记录/u);
  expect(html).not.toContain("问活动、找人");
  expect(html.match(/本场联系人/g)).toHaveLength(1);
  const closed = review(false);
  expect(closed).toContain("本场联系人");
  expect(closed).not.toContain("活动助手");
  expect(closed.match(/本场联系人/g)).toHaveLength(1);
});
