import { api, ApiFailure } from "@jiaoji/api-client";
import {
  ContentReport,
  reviewOriginal,
  reportInstance,
  type ActivityList,
  type EventPost,
  type ResolveContentReport,
} from "@jiaoji/schema";
import { reportPath } from "@jiaoji/web-kit/event/report-content";

export type Decision = ResolveContentReport["decision"];
export type Preview = { title: string; body: string; images: string[] };

const changed = () => new Error("举报状态有变，请刷新列表后再核查。");
const source = (row: ContentReport) =>
  row.instance_id ? "?instance_id=" + encodeURIComponent(row.instance_id) : "";
const path = (row: ContentReport, suffix = "") =>
  reportPath(row.event_id, row.target_kind) + "/" + row.id + suffix + source(row);

function receipt(row: ContentReport, value: unknown) {
  const parsed = ContentReport.safeParse(value);
  if (!parsed.success) throw changed();
  const current = parsed.data;
  if (
    current.id !== row.id ||
    current.event_id !== row.event_id ||
    current.target_kind !== row.target_kind ||
    reportInstance(current) !== reportInstance(row) ||
    current.target_id !== row.target_id ||
    current.activity_id !== row.activity_id ||
    current.reason !== row.reason
  )
    throw changed();
  return current;
}

async function latest(row: ContentReport) {
  return receipt(row, await api(path(row), "GET", undefined, AbortSignal.timeout(12_000)));
}

async function confirmPending(row: ContentReport) {
  const current = await latest(row);
  if (current.status !== "pending" || current.version !== row.version) throw changed();
}

// 管理列表按是否结案分组。读取下一页期间若游标那条改了组，不能把漏掉待办的页当成末页。
export async function verifyCursors(previous: {
  rows: ContentReport[];
  posts: string | null;
  boards: string | null;
}) {
  const pending = previous.rows.filter(
    (row) =>
      row.status === "pending" &&
      row.id === (row.target_kind === "post" ? previous.posts : previous.boards),
  );
  await Promise.all(pending.map(confirmPending));
}

function activityPreview(row: ContentReport, list: ActivityList): Preview | null {
  if (list.role !== "organizer")
    throw new ApiFailure("forbidden", "管理权限已变化，请回活动主页。");
  const item = list.items.find((board) => board.id === row.activity_id);
  return item ? reviewOriginal(item, row) : null;
}

/** 只在核查时读取仍可见的原文，不复制作者、申请人或队伍名单。 */
export async function inspect(row: ContentReport): Promise<Preview | null> {
  await confirmPending(row);
  const base = "/events/" + row.event_id;
  const signal = AbortSignal.timeout(15_000);
  if (row.target_kind !== "post") {
    const list = await api<ActivityList>(base + "/activities", "GET", undefined, signal);
    return activityPreview(row, list);
  }
  try {
    const post = await api<EventPost>(
      base + "/posts/" + row.target_id + source(row),
      "GET",
      undefined,
      signal,
    );
    if (post.id !== row.target_id) throw changed();
    return {
      title: post.kind === "announcement" ? "公告" : "广场帖子",
      body: post.body,
      images: post.images.map((image) => image.id),
    };
  } catch (failure) {
    if (failure instanceof ApiFailure && failure.code === "not_found") return null;
    throw failure;
  }
}

export async function resolveReport(row: ContentReport, decision: Decision, key: string) {
  if (row.status !== "pending") throw changed();
  const body: ResolveContentReport = { request_id: key, version: row.version, decision };
  const expected = decision === "hide" ? "hidden" : "kept";
  try {
    const saved = await api(path(row, "/decision"), "POST", body, AbortSignal.timeout(15_000));
    const result = receipt(row, saved);
    if (result.status !== expected || result.version !== row.version + 1) throw changed();
    return result;
  } catch (failure) {
    if (
      !(failure instanceof ApiFailure) ||
      !["network", "internal", "unavailable"].includes(failure.code)
    )
      throw failure;
    const current = await latest(row);
    if (current.status === expected && current.version === row.version + 1) return current;
    if (current.status !== "pending" || current.version !== row.version) throw changed();
    throw failure;
  }
}
