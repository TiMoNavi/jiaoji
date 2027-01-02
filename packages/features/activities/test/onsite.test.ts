import { describe, expect, it } from "vitest";
import { checkinSource, receiptText } from "../src/modules/checkin/receipt";
import { checkinUrl, scanFrom, searchPeople, deskPeople } from "../src/manage/routes";

const eventId = "b2343456-3caa-4781-8910-000000000010";
const activityId = "b2343456-3caa-4781-8910-000000000020";
const target = { eventId, activityId, code: "MATE23", token: "Gate_7" };

describe("投屏与扫码", () => {
  it("二维码回到同一场、同一板块，去掉无关参数", () => {
    const url = new URL(checkinUrl("https://local.invalid", target));
    expect(url.pathname).toBe("/checkin");
    url.searchParams.set("name", "别把名字带出去");
    expect(scanFrom(url.searchParams)).toEqual(target);
    expect(checkinUrl(url.origin, scanFrom(url.searchParams)!)).not.toContain("name=");
  });
  it("链接残缺、超长或板块编号无效时不发写请求", () => {
    const query = new URL(checkinUrl("https://local.invalid", target)).searchParams;
    query.delete("t");
    expect(scanFrom(query)).toBeNull();
    query.set("t", "x".repeat(65));
    expect(scanFrom(query)).toBeNull();
    query.set("t", "test");
    query.set("activity", "another/event");
    expect(scanFrom(query)).toBeNull();
  });
  it("补签注明真实来源，旧记录不猜操作者", () => {
    expect(checkinSource("admin")).toBe("管理员补签");
    expect(checkinSource("owner")).toBe("创建者补签");
    expect(checkinSource("staff")).toBe("工作人员补签");
    expect(checkinSource(undefined, "organizer")).toBe("人工补签");
    expect(checkinSource(undefined, "scan")).toBe("扫码签到");
    expect(receiptText("2032-01-01T10:05:00.000Z", "staff")).toContain("工作人员补签");
  });
  it("按显示名查找，不按隐藏编号搜人，重名成员分别操作", () => {
    const items = [
      { user_id: "a", display_name: "海灯" },
      { user_id: "b", display_name: "海灯" },
      { user_id: "c", display_name: "Jade" },
    ];
    expect(searchPeople(items, " 海 灯 ")).toEqual(items.slice(0, 2));
    expect(searchPeople(items, "JADE")).toEqual(items.slice(2));
    expect(searchPeople(items, "b")).toEqual([]);
  });
});

describe("当次补签名单", () => {
  it("补签可按当次核对号查找同名者，但不按内部编号查找", () => {
    const people = [
      { user_id: eventId, display_name: "海灯", checkin_ref: "ABCD-1234-1" },
      { user_id: activityId, display_name: "海灯", checkin_ref: "ABCD-1234-2" },
    ];
    expect(searchPeople(people, "abcd 1234 2")).toEqual([people[1]]);
    expect(searchPeople(people, "ABCD-1234")).toEqual(people);
    expect(searchPeople(people, "海灯")).toEqual(people);
    expect(searchPeople(people, eventId)).toEqual([]);
  });
});

describe("工作台名单的现场职责", () => {
  const first = { user_id: "a", display_name: "小莘" };
  const other = { user_id: "b", display_name: "宁书" };
  const members = { items: [first, other], self_id: "a" };
  const records = new Map([["a", "已签到"]]);
  it("工作人员可以为自己补签，不能确认自己的任务", () => {
    expect(deskPeople(members, "checkin", records, "all")).toEqual([first, other]);
    expect(deskPeople(members, "tasks", records, "all")).toEqual([other]);
  });
  it("提前改期只撤销已记的项目，正常开放后再按未完成筛选", () => {
    expect(deskPeople(members, "checkin", records, "confirmed")).toEqual([first]);
    expect(deskPeople(members, "checkin", records, "pending")).toEqual([other]);
    expect(deskPeople(undefined, "checkin", records, "all")).toEqual([]);
  });
});
