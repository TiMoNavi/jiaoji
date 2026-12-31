import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  defaultEventKind,
  DEFAULT_EVENT_SETTINGS,
  EMPTY_EVENT_INFO,
  JOIN_POLICIES,
  joinOptions,
  type EventEdit,
  type EventSummary,
  type OwnedEvent,
} from "@jiaoji/schema";
import { PendingChanges } from "../src/create-event/review";
import { DescriptionField, EnrollmentFields } from "../src/form-fields";
import { toFormState } from "../src/form-state";
import { MyEventList } from "../src/my-events";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;

const draft: EventSummary = {
  id: randomUUID(),
  title: "纸船工坊",
  status: "draft",
  code: null,
  starts_at: null,
  ends_at: null,
  location: "",
  role: "organizer",
  state: "active",
  member_count: 1,
};

vi.mock("@jiaoji/web-kit/lib/session", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useSession: () => ({
    session: {
      state: "signed-in",
      account: { display_name: "纸船" },
      events: { organized: [draft], joined: [] },
    },
  }),
}));
vi.mock("@jiaoji/web-kit/components/flow/shell", () => ({
  useInvitationCode: () => ({ code: "" }),
}));
vi.mock("@jiaoji/web-kit/components/effects/text-reveal", () => ({ TextReveal: () => null }));

it("我的活动从办活动入口继续本机草稿，已有草稿仍从原卡片管理", () => {
  const html = renderToStaticMarkup(createElement(MyEventList));
  expect(html).toContain('href="/organizer/new"');
  expect(html).toContain("接着填这台设备上的草稿");
  expect(html).not.toContain("/organizer/new/form");
  expect(html).not.toContain("新建草稿");
  expect(html).toContain('href="/organizer/' + draft.id + '"');
  expect(html).toContain("纸船工坊，草稿，管理活动");
});

it("旧表单使用三屏同一组选项，简介可选", () => {
  const props = { form: toFormState(null), set: vi.fn() };
  const html = renderToStaticMarkup(createElement(EnrollmentFields, { ...props, blocked: "" }));
  expect(html).toContain("谁能来");
  for (const policy of JOIN_POLICIES) {
    expect(html).toContain(joinOptions[policy].label);
    expect(html).toContain('value="' + policy + '"');
  }
  const description = renderToStaticMarkup(createElement(DescriptionField, props));
  expect(description).not.toContain("发布必填");
});

function review(edit: EventEdit, status: OwnedEvent["status"] = "draft") {
  const event: OwnedEvent = {
    ...draft,
    status,
    kind: defaultEventKind,
    join_policy: "open",
    audience: "",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    announcement: "",
    settings: DEFAULT_EVENT_SETTINGS,
    info: EMPTY_EVENT_INFO,
    pending_count: 0,
    is_owner: true,
    pending: { id: randomUUID(), edit },
  };
  return renderToStaticMarkup(
    createElement(PendingChanges, { event, busy: false, answer: vi.fn() }),
  );
}

it.each(JOIN_POLICIES)("在旧对话核对修改 %s 时，名称和按钮所选一致", (join_policy) => {
  const html = review({ join_policy });
  expect(html).toContain("<dt>谁能来</dt><dd>" + joinOptions[join_policy].label + "</dd>");
});

it.each([
  { starts_at: "2027-01-02T09:00:00+08:00" },
  { ends_at: "2027-01-02T10:00:00+08:00" },
  { location: "纸船一号工坊" },
  { time_pending: true },
  { untimed: false },
  { time_pending: false, starts_at: "2027-01-02T11:00:00+08:00", location: "河畔" },
])("对话中改时间或地点 %j，只在已发布活动确认前预告一条站内通知", (edit) => {
  const html = review(edit, "published");
  expect(html.match(/1 位已报名的人各发一条站内通知/g)).toHaveLength(1);
  expect(html).toContain("不发短信或微信");
  expect(review(edit)).not.toContain("站内通知");
});

it("修改说明文字时不提示改期通知", () => {
  expect(review({ description: "欢迎来体验" }, "published")).not.toContain("站内通知");
});
