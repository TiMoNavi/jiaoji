import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { api, ApiFailure } from "@jiaoji/api-client";
import type * as ApiClient from "@jiaoji/api-client";
import {
  ReportContent,
  reportRequestId,
  sendReport,
  type ReportTarget,
} from "../src/event/report-content";

vi.mock("@jiaoji/api-client", async (original) => ({
  ...(await original<typeof ApiClient>()),
  api: vi.fn(),
}));

const eventId = randomUUID(),
  activityId = randomUUID(),
  targetId = randomUUID();
const post: ReportTarget = { kind: "post", targetId, eventId };
const team: ReportTarget = { kind: "team", activityId, targetId, eventId };
const project: ReportTarget = { kind: "project", activityId, targetId, eventId };
const read = vi.mocked(api);

function record(target: ReportTarget) {
  return {
    id: randomUUID(),
    event_id: eventId,
    target_id: targetId,
    target_kind: target.kind,
    activity_id: target.kind === "post" ? null : activityId,
    version: 1,
    reason: "personal_data",
    status: "pending",
    created_at: new Date().toISOString(),
    resolved_at: null,
  };
}

afterEach(() => read.mockReset());

for (const target of [post, team, project]) {
  it("只把目标编号、原因和请求号发给对应服务 " + target.kind, async () => {
    const saved = record(target);
    const requestId = reportRequestId();
    read.mockResolvedValueOnce(saved);
    expect(await sendReport(target, "personal_data", requestId)).toEqual(saved);
    const board = target.kind !== "post";
    expect(read).toHaveBeenCalledWith(
      "/events/" + eventId + (board ? "/activities" : "") + "/content-reports",
      "POST",
      {
        target_kind: target.kind,
        target_id: targetId,
        reason: "personal_data",
        request_id: requestId,
        ...(board ? { activity_id: activityId } : {}),
      },
      expect.any(AbortSignal),
    );
  });
}

it("断流后只读核对本人相同目标的待办，不会自动再发", async () => {
  const saved = record(team);
  read.mockRejectedValueOnce(new ApiFailure("network", "超时"));
  read.mockResolvedValueOnce({ items: [saved], next_cursor: null });
  expect(await sendReport(team, "personal_data", reportRequestId())).toEqual(saved);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1]?.[0]).toBe(
    "/events/" + eventId + "/activities/content-reports?scope=mine",
  );
});

it("断流后另一板块同编号的记录不能冒充成功，重试保留请求号", async () => {
  const key = reportRequestId();
  read.mockRejectedValueOnce(new ApiFailure("network", "超时"));
  read.mockResolvedValueOnce({
    items: [{ ...record(team), activity_id: randomUUID() }],
    next_cursor: null,
  });
  await expect(sendReport(team, "personal_data", key)).rejects.toThrow("超时");
  read.mockResolvedValueOnce(record(team));
  await sendReport(team, "personal_data", key);
  expect(read.mock.calls[2]?.[2]).toEqual(read.mock.calls[0]?.[2]);
});

it("无权时不再追问或提交，错场的回执也不接收", async () => {
  read.mockRejectedValueOnce(new ApiFailure("forbidden", "请先入场"));
  await expect(sendReport(post, "personal_data", reportRequestId())).rejects.toThrow("请先入场");
  expect(read).toHaveBeenCalledTimes(1);
  read.mockResolvedValueOnce({ ...record(post), event_id: randomUUID() });
  await expect(sendReport(post, "personal_data", reportRequestId())).rejects.toThrow();
});

it("打开前只出现举报入口，不复制内容和实名", () => {
  const html = renderToStaticMarkup(<ReportContent {...project} />);
  expect(html).toContain("举报");
  expect(html).toContain('aria-haspopup="dialog"');
  expect(html).not.toContain(targetId);
  expect(read).not.toHaveBeenCalled();
});

it("广场举报和断流核对使用同一入口，旧件或错误实例回执不作数", async () => {
  const instanceId = randomUUID();
  const target = { ...post, kind: "post" as const, instanceId };
  const saved = { ...record(post), instance_id: instanceId };
  read.mockRejectedValueOnce(new ApiFailure("network", "超时"));
  read.mockResolvedValueOnce({ items: [saved], next_cursor: null });
  expect(await sendReport(target, "personal_data", reportRequestId())).toEqual(saved);
  const root = "/events/" + eventId + "/content-reports";
  expect(read.mock.calls.map((args) => args[0])).toEqual([
    root + "?instance_id=" + instanceId,
    root + "?scope=mine&instance_id=" + instanceId,
  ]);
  for (const row of [record(post), { ...saved, instance_id: randomUUID() }]) {
    read.mockResolvedValueOnce(row);
    await expect(sendReport(target, "personal_data", reportRequestId())).rejects.toThrow(
      "未能确认",
    );
  }
});
