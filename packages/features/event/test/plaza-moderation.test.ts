import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type * as ApiClient from "@jiaoji/api-client";
import { api, ApiFailure } from "@jiaoji/api-client";
import type { ContentReport } from "@jiaoji/schema";
import { listReports } from "@jiaoji/web-kit/event/report-content";
import { inspect, resolveReport, verifyCursors } from "../src/moderation/api";
import { pendingReport, selectedPlaza } from "../src/manage/report-requests";

vi.mock("@jiaoji/api-client", async (original) => ({
  ...(await original<typeof ApiClient>()),
  api: vi.fn(),
}));

const call = vi.mocked(api);
const event = randomUUID();
const board = randomUUID();
const target = randomUUID();

function entry(kind: ContentReport["target_kind"]): ContentReport {
  return {
    id: randomUUID(),
    event_id: event,
    target_kind: kind,
    target_id: target,
    activity_id: kind === "post" ? null : board,
    version: 1,
    status: "pending",
    reason: "advertising",
    created_at: new Date().toISOString(),
    resolved_at: null,
  };
}

function original(kind: ContentReport["target_kind"]) {
  if (kind === "post")
    return {
      id: target,
      body: "纸桥旁的广告",
      images: [],
      author: { display_name: "不可复制身份" },
    };
  const privateMember = { members: ["不显示队员"], applicants: ["不显示申请人"] };
  const teams = [
    { id: target, name: "纸桥组", recruiting: "角色招募", gaps: ["讲解"], ...privateMember },
  ];
  const entries = [
    { id: target, title: "纸桥作品", summary: "测试记录", gaps: [], url: "", ...privateMember },
  ];
  const item = kind === "team" ? { kind, data: { teams } } : { kind: "board", data: { entries } };
  return { role: "organizer", items: [{ ...item, open: true, id: board }] };
}

function result(row: ContentReport, status: "kept" | "hidden"): ContentReport {
  return { ...row, version: 2, status, resolved_at: new Date().toISOString() };
}

afterEach(() => call.mockReset());

it.each(["post", "team", "project"] as const)(
  "加载下一页时 %s 游标已结案，提示刷新且不取原文",
  async (kind) => {
    const cursor = entry(kind);
    call.mockResolvedValueOnce(result(cursor, "kept"));
    const page = {
      rows: [...Array.from({ length: 49 }, () => entry(kind)), cursor],
      posts: kind === "post" ? cursor.id : null,
      boards: kind === "post" ? null : cursor.id,
    };
    await expect(verifyCursors(page)).rejects.toThrow("刷新列表");
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0]?.[0]).toContain("/content-reports/" + cursor.id);
  },
);

it("已结案的位置不会再变组，翻页不用重查", async () => {
  const post = result(entry("post"), "kept");
  const board = result(entry("team"), "hidden");
  await verifyCursors({ rows: [entry("team"), post, board], posts: post.id, boards: board.id });
  expect(call).not.toHaveBeenCalled();
});

it("首页核对各广场与共用的现场队列，首次打开跳到待处理广场，手动选择优先", async () => {
  const original = randomUUID();
  const second = randomUUID();
  const instances = [original, second];
  const done = { ...result(entry("post"), "kept"), instance_id: original };
  const pending = { ...entry("post"), instance_id: second };
  call
    .mockResolvedValueOnce({ items: [done], next_cursor: null })
    .mockResolvedValueOnce({ items: [pending], next_cursor: null })
    .mockResolvedValueOnce({ items: [], next_cursor: null });
  const destination = await pendingReport(event, instances, true);
  expect(destination).toEqual({ instanceId: second });
  expect(selectedPlaza(instances, original, undefined, destination?.instanceId)).toBe(second);
  expect(selectedPlaza(instances, original, original, destination?.instanceId)).toBe(original);
  expect(selectedPlaza(instances, original, second, original)).toBe(second);
  expect(call.mock.calls.map(([url]) => url)).toEqual([
    "/events/" + event + "/content-reports?scope=manage&instance_id=" + original,
    "/events/" + event + "/content-reports?scope=manage&instance_id=" + second,
    "/events/" + event + "/activities/content-reports?scope=manage",
  ]);
});

it.each(["team", "project"] as const)("没有广场时也提示 %s 举报，结清后消失", async (kind) => {
  const row = entry(kind);
  call
    .mockResolvedValueOnce({ items: [row], next_cursor: null })
    .mockResolvedValueOnce({ items: [result(row, "hidden")], next_cursor: null });
  expect(await pendingReport(event, [], true)).toEqual({ instanceId: undefined });
  expect(await pendingReport(event, [], true)).toBeNull();
  expect(call).toHaveBeenCalledTimes(2);
});

it("没有核实的队列不当作已结清，切换账号或撤权不沿用已收到的提示", async () => {
  const id = randomUUID();
  call.mockRejectedValueOnce(new Error("offline"));
  await expect(pendingReport(event, [id], false)).rejects.toThrow("重试");
  call
    .mockResolvedValueOnce({ items: [{ ...entry("post"), instance_id: id }], next_cursor: null })
    .mockRejectedValueOnce(new ApiFailure("forbidden", "管理权限已变化"));
  await expect(pendingReport(event, [id], true)).rejects.toMatchObject({ code: "forbidden" });
});

for (const kind of ["post", "team", "project"] as const) {
  const root = `/events/${event}${kind === "post" ? "" : "/activities"}/content-reports`;

  it(kind + " 先核对举报当前版本，再读本场原文，不复制身份和申请资料", async () => {
    const row = entry(kind);
    call.mockResolvedValueOnce(row).mockResolvedValueOnce(original(kind));
    const view = await inspect(row);
    expect(call.mock.calls[0]?.[0]).toBe(root + "/" + row.id);
    expect(JSON.stringify(view)).toContain("纸桥");
    expect(JSON.stringify(view)).not.toMatch(/不可复制|不显示|申请人/);
  });

  for (const decision of ["hide", "keep"] as const) {
    it(kind + " 确认 " + decision + " 时附本次请求号和已核对的版本", async () => {
      const row = entry(kind);
      const key = randomUUID();
      const saved = result(row, decision === "hide" ? "hidden" : "kept");
      call.mockResolvedValueOnce(saved);
      expect(await resolveReport(row, decision, key)).toEqual(saved);
      expect(call).toHaveBeenCalledWith(
        root + "/" + row.id + "/decision",
        "POST",
        { request_id: key, version: row.version, decision },
        expect.any(AbortSignal),
      );
    });
  }
}

it("本人和管理者使用不同范围，续页沿用当前来源和游标", async () => {
  const cursor = randomUUID();
  call
    .mockResolvedValueOnce({ items: [entry("post")], next_cursor: null })
    .mockResolvedValueOnce({ items: [entry("project")], next_cursor: null });
  await listReports(event, "post", "mine");
  await listReports(event, "team", "manage", cursor);
  expect(call.mock.calls.map(([url]) => url)).toEqual([
    "/events/" + event + "/content-reports?scope=mine",
    "/events/" + event + "/activities/content-reports?scope=manage&cursor=" + cursor,
  ]);
});

it("错场和错误来源不显示其他记录", async () => {
  for (const row of [entry("team"), { ...entry("post"), event_id: randomUUID() }]) {
    call.mockResolvedValueOnce({ items: [row], next_cursor: null });
    await expect(listReports(event, "post", "manage")).rejects.toThrow("无法核对");
  }
});

it("已经处理或换版时不再请求原文，也不能重复处理", async () => {
  const row = entry("post");
  const done = result(row, "hidden");
  call.mockResolvedValueOnce(done);
  await expect(inspect(row)).rejects.toThrow("刷新");
  await expect(resolveReport(done, "keep", randomUUID())).rejects.toThrow();
  expect(call).toHaveBeenCalledTimes(1);
});

it("管理权限失效后停止处理，读不到的队伍不回显", async () => {
  const row = entry("team");
  call.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...original("team"), role: "member" });
  await expect(inspect(row)).rejects.toThrow("管理");
  call.mockResolvedValueOnce(row).mockResolvedValueOnce({ role: "organizer", items: [] });
  expect(await inspect(row)).toBeNull();
});

it("提交断流时重新核对结果，只读一次，不重发写入", async () => {
  const row = entry("team");
  const saved = result(row, "kept");
  call.mockRejectedValueOnce(new ApiFailure("network", "网络中断")).mockResolvedValueOnce(saved);
  expect(await resolveReport(row, "keep", randomUUID())).toEqual(saved);
  expect(call.mock.calls.map(([, method]) => method)).toEqual(["POST", "GET"]);
});

it("另开的入口核对详情、原文和决定都传原编号，缺号或错号的回执均不采纳", async () => {
  const row = { ...entry("post"), instance_id: randomUUID() };
  const source = "?instance_id=" + row.instance_id;
  call
    .mockResolvedValueOnce(row)
    .mockResolvedValueOnce(original("post"))
    .mockResolvedValueOnce(result(row, "kept"));
  await inspect(row);
  await resolveReport(row, "keep", randomUUID());
  expect(call.mock.calls.map(([url]) => url)).toEqual([
    "/events/" + event + "/content-reports/" + row.id + source,
    "/events/" + event + "/posts/" + target + source,
    "/events/" + event + "/content-reports/" + row.id + "/decision" + source,
  ]);
  for (const instance_id of [undefined, randomUUID()]) {
    call.mockResolvedValueOnce({ ...row, instance_id });
    await expect(inspect(row)).rejects.toThrow("状态有变");
  }
});

it("隐藏的队伍与不匹配的板块不会交出原文", async () => {
  const row = entry("team");
  for (const item of [
    { kind: "team", data: { teams: [{ id: target, hidden: true }] } },
    { kind: "board", data: { entries: [] } },
  ]) {
    call
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ role: "organizer", items: [{ ...item, id: board }] });
    expect(await inspect(row)).toBeNull();
  }
});
