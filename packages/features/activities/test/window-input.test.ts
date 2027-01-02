import { it, expect } from "vitest";
import { blockDefinition, windowDigest, type MemberHome } from "@jiaoji/schema";
import { loadPages } from "../src/module-pages";
import { displayOf } from "../src/module-view";
import { approved, permissionsOf, type WindowActivity } from "../src/external/view";
import { checkedItem, usableWindow } from "../src/external/access";
import { approvalChanges } from "../src/external/settings";
import { ownFields, prepareInput, publicFields } from "../src/external/input";
import { writeScope } from "../src/external/controls";
import { windowLifetime } from "../src/external";

const approval = {
  version: blockDefinition("echo_wall").version,
  digest: windowDigest("echo_wall")!,
};
const item: WindowActivity = {
  id: "instance",
  kind: "echo_wall",
  title: "回声",
  version: 9,
  config: {},
  open: true,
  links: {},
  data: {
    window: approval,
    commit_scope: "once",
    can_submit: true,
    mine: [
      { id: "own", mine: true, values: { note: "好天气", extra: "未登记字段" } },
      { id: "wrong", mine: false, values: { note: "别处内容" } },
    ],
    items: [{ id: "not-mine", values: { note: "场内榜单" } }],
    content: { body: "不传正文", image: "不传图片" },
  },
};
const home = {
  poster: {
    title: "春游",
    starts_at: "2027-02-01T00:00:00Z",
    ends_at: null,
    location: "忽略地址",
    poster_id: null,
  },
  phases: [{ id: "custom", label: "踏青", goal: "忽略步骤目标" }],
  current_phase: "custom",
  phase_gap: false,
} satisfies Pick<MemberHome, "poster" | "phases" | "current_phase" | "phase_gap">;

it("没有列表更新时收起窗口，不能超过本板块的截止时刻", () => {
  const deadline = "2027-02-18T12:00:00Z";
  const limited = { ...item, config: { closes_at: deadline } };
  const now = Date.parse(deadline);
  expect(windowLifetime(item, now)).toBe(45000);
  expect(windowLifetime(limited, now - 5000)).toBe(5000);
  expect(windowLifetime(limited, now + 1)).toBe(0);
});

it("外部板块通过同一目录加载设置和参与入口", async () => {
  const views = await loadPages(item.kind);
  expect(views.Member).toBeTypeOf("function");
  expect(views.Settings).toBeTypeOf("function");
  expect(displayOf(item.kind).brief(item)).toContain("已开放");
});

it("须逐项审批，变更版本和指纹均需重审，撤销同时关闭及取消通知", () => {
  const all = [...permissionsOf(item)];
  expect(approvalChanges(item, all.slice(1), false)).toBeUndefined();
  expect(approvalChanges(item, [...all, all[0]!], false)).toBeUndefined();
  expect(approvalChanges(item, all, true)).toEqual({ config: { window_approval: approval } });
  expect(
    approvalChanges({ ...item, config: { notify: true, window_approval: approval } }, [], false),
  ).toEqual({ config: {}, open: false });
  expect(approved(item, approval)).toBe(true);
  expect(approved(item, { ...approval, version: approval.version + 1 })).toBe(false);
  expect(approved(item, { ...approval, digest: "0".repeat(64) })).toBe(false);
  expect(approved(item, { ...approval, extra: true })).toBe(false);
});

it("平台停用、活动已结束、缺少本次授权和入场凭据都不能打开", () => {
  expect(usableWindow(item, false)).toBe(true);
  expect(usableWindow(item, true)).toBeFalsy();
  expect(usableWindow({ ...item, open: false }, false)).toBeFalsy();
  for (const change of [
    { unavailable: true },
    { window: undefined },
    { commit_scope: undefined },
    { window: { ...approval, digest: "0".repeat(64) } },
    { commit_scope: "new admission" },
  ]) {
    const updated = { ...item, data: { ...item.data, ...change } };
    expect(() => checkedItem([updated], item)).toThrow();
  }
  expect(() => checkedItem([{ ...item, version: 10 }], item)).toThrow();
  expect(() => checkedItem([{ ...item, id: "another" }], item)).toThrow();
  expect(checkedItem([item], item)).toBe(item);
});

it("只投递已声明的本人字段，记录编号、场次标识、名单和资料不出主页面", () => {
  const person = { nickname: "小禾", avatar: "图片" };
  const input = prepareInput(item, { nickname: false, avatar: false }, home, person);
  expect(input).toEqual({
    event: { title: "春游" },
    records: [{ note: "好天气" }],
    theme: { color: "#5430be", font: "system-ui", size: 16 },
  });
  const named = prepareInput(item, { nickname: true, avatar: true }, home, person);
  expect(named.self).toEqual({ nickname: "小禾" });
  expect(writeScope({ item, userId: "owner", approval, input })).toEqual({
    version: 9,
    expected_user_id: "owner",
    commit_scope: "once",
  });
});

it("头像、昵称、当前阶段与时间分别授权，没有时间或处于步骤空档时不补造", () => {
  const person = { nickname: "名字", avatar: "缩略图" };
  expect(
    ownFields(["self.avatar", "self.nickname"], { nickname: false, avatar: true }, person),
  ).toEqual({ avatar: "缩略图" });
  expect(ownFields(["self.avatar"], { nickname: true, avatar: false }, person)).toEqual({});
  expect(publicFields(["event.time", "event.phase"], home)).toEqual({
    time: home.poster.starts_at,
    phase: "踏青",
  });
  expect(
    publicFields(["event.time", "event.phase"], {
      ...home,
      poster: { ...home.poster, starts_at: null },
      phase_gap: true,
    }),
  ).toEqual({});
});
