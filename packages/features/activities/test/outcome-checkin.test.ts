import { ScanResponse } from "../src/modules/checkin/scan-response";
import { createElement } from "react";
import { expect, it } from "vitest";
import { checkinSource, scanReceipt } from "../src/modules/checkin/receipt";
import { Success } from "../src/modules/checkin/success";
import { CheckinBlock } from "../src/modules/checkin/member";
import type { Checkin, Schedule } from "../src/activity-types";
import { base, at, member, render } from "./outcome-samples";

const gate: Checkin = {
  ...base,
  kind: "checkin",
  config: { item_id: null },
  data: {
    checked_in_at: at,
    source: "scan",
    checkin_ref: "B3DD-6AB1",
    session_label: "科创分享会",
    present: [{ user_id: "other-private", at, by: "scan", checkin_ref: "FFFF-9999" }],
  },
};

it("扫码成功只带回本次入场允许展示的个人字段，核对号和返回入口取自实际场次", () => {
  const received = scanReceipt(gate, "EAST");
  if (!received.done) throw Error("没有签到记录");
  expect(JSON.stringify(received)).not.toMatch(/other-private|FFFF-9999|present/);
  const page = (code: string) =>
    render(createElement(Success, { record: received.record, code, page: true }));
  const html = page(member.code);
  expect(html).toContain("签到成功");
  expect(html).toContain("扫码签到");
  for (const value of ["东厅", "科创分享会", "B3DD-6AB1", "不能验证身份", at, "/e/" + member.code])
    expect(html).toContain(value);
  expect(page("")).toContain('href="/events"');
  expect(page("")).toContain("去我的活动");
  expect(page("")).not.toContain("进入活动主页");
});

it.each(["owner", "admin", "staff", "manual"] as const)(
  "本人补签按活动时区展示来源 %s，工作人员才有投影入口",
  (source) => {
    const activity = { ...gate, data: { checked_in_at: at, source } };
    const view = (onsite: boolean) =>
      render(createElement(CheckinBlock, { ...member, onsite, activity }));
    const mine = view(false);
    expect(mine).toContain("09:04");
    expect(mine).toContain(checkinSource(source));
    expect(mine).not.toMatch(/我的核对号|打开签到大屏|管理员名单|扫码签到/);
    expect(view(true)).toContain("打开签到大屏");
  },
);

it("旧记录、无效日期和缺失记录不生成成功凭条，保留现场补救入口", () => {
  for (const data of [
    { ...gate.data, historical: true },
    { checked_in_at: "无效" },
    { checked_in_at: null },
  ]) {
    const activity = { ...gate, data };
    expect(scanReceipt(activity, gate.id).done).toBe(false);
    const result = render(createElement(CheckinBlock, { ...member, activity }));
    expect(result).not.toMatch(/签到成功|jr-frame|FFFF-9999/);
    expect(result).toContain("刷新签到状态");
  }
  const old = { ...gate, data: { ...gate.data, historical: true } };
  expect(render(createElement(CheckinBlock, { ...member, activity: old, ended: true }))).toContain(
    "待核实的历史签到",
  );
});

it("只从关联且开放的日程取详情，关闭后不透露标题地点和讲者资料", () => {
  const source: Schedule = {
    ...base,
    id: "main",
    kind: "schedule",
    config: {
      items: [
        {
          id: "talk",
          title: "书房演示",
          starts_at: at,
          ends_at: null,
          location: "西楼小室",
          track: "试制",
          speaker: "隐藏嘉宾",
          description: "",
        },
      ],
    },
    data: { favorites: [] },
  };
  const activity = {
    ...gate,
    links: { sessions: source.id },
    config: { item_id: "talk" },
    data: { checked_in_at: at },
  };
  const page = (open: boolean) =>
    render(createElement(CheckinBlock, { ...member, activity, items: [{ ...source, open }] }));
  expect(page(true)).toContain("书房演示");
  expect(page(true)).toContain("西楼小室");
  expect(page(true)).not.toContain("隐藏嘉宾");
  expect(page(false)).not.toMatch(/书房演示|西楼小室|隐藏嘉宾/);
});

it("核对、故障重试和完成共享唯一状态区，完整播报签到结果且不读出核对号", () => {
  const ok = scanReceipt({ ...gate, data: { ...gate.data, source: "staff" } }, gate.id);
  if (!ok.done) throw Error("缺少回执");
  const failed = { done: false as const, message: "网络中断", retry: true };
  const states = [undefined, failed, ok].map((receipt) => {
    const page = ScanResponse({ receipt, code: member.code, retry: () => {} });
    const html = render(page);
    expect(html.match(/role="status"/gu)).toHaveLength(1);
    expect(html).toContain('aria-atomic="true"');
    const message = html.match(/<p [^>]*role="status"[^>]*>(.*?)<\/p>/u)?.[1];
    const region = page.props.children[1];
    return { html, message, tag: page.type, node: region.type, key: region.key };
  });
  for (const view of states)
    expect(view).toMatchObject({ tag: "section", node: "p", key: "scan-status" });
  expect(states[0].message).toContain("正在核对");
  expect(states[1].message).toBe("网络中断");
  expect(states[1].html).toContain("重试签到");
  expect(states[2].message).toBe(ok.message + " · " + ok.title);
  expect(states[2].message).toMatch(/签到成功（\d\d:\d\d） · 工作人员补签 · 东厅 · 科创分享会/u);
  expect(states[2].message).not.toContain("B3DD-6AB1");
  expect(states[2].html).not.toContain("重试签到");
});
