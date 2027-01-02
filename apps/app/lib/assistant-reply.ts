import { ApiFailure, readEvents } from "@jiaoji/api-client";
import type { Entry } from "./agent";
import { applyThreadEvent, latestPerson } from "./thread-events";
import type { Purpose, Transcript } from "./assistant-session";

function safeEvent(purpose: Purpose, type: string, data: Record<string, unknown>) {
  if (
    type === "run.error" ||
    (type === "message.done" &&
      (data.finish_reason === "error" || data.finish_reason === "cancelled"))
  )
    throw new ApiFailure("unavailable", "这轮对话已中断，请重新核对权限");
  if (type !== "ui.directive") return true;
  if (data.tool === "ui.ask_choice") return true;
  return (
    purpose === "people" &&
    typeof data.tool === "string" &&
    [
      "ui.show_people",
      "ui.show_skills",
      "ui.open_person",
      "ui.compare_people",
      "ui.show_need",
      "ui.show_shortlist",
    ].includes(data.tool)
  );
}

function streamBody(response: Response) {
  if (response.status === 401) throw new ApiFailure("unauthorized", "请重新登录");
  if (response.status === 403 || response.status === 404)
    throw new ApiFailure("forbidden", "助手或本场权限已变化，请重新打开");
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.startsWith("text/event-stream")
  )
    throw new ApiFailure("unavailable", "助手暂时无法连接，请稍后重试");
  return response.body;
}

/** 等待和收到回复时共用同一条提问的编号，原气泡留在原位。 */
export function startTurn(previous: Transcript, text?: string) {
  const entries = previous.entries;
  const counter = { current: entries.reduce((max, entry) => Math.max(max, entry.id), 0) };
  if (!text) return { entries, counter };
  const question: Entry = { kind: "me", id: ++counter.current, text };
  return { entries: [...entries, question], counter };
}

// 先在独立缓冲区整理一轮。流中权限变化、复验失败或读到一半断开，都不能把前半段留在页面。
export async function readReply(
  purpose: Purpose,
  response: Response,
  previous: Transcript,
  signal: AbortSignal,
  text?: string,
) {
  const start = startTurn(previous, text);
  let entries = start.entries;
  let completed = previous.round;
  let incomplete = false;
  const patch = (change: (items: Entry[]) => Entry[]) => {
    entries = change(entries);
  };
  const output = { counter: start.counter, opts: { current: {} }, patch };
  await readEvents(streamBody(response), (type, data) => {
    signal.throwIfAborted();
    incomplete = type !== "message.done";
    if (!incomplete) completed++;
    if (safeEvent(purpose, type, data)) applyThreadEvent(output, type, data, completed + 1);
  });
  signal.throwIfAborted();
  if (incomplete || (text && completed === previous.round))
    throw new ApiFailure("unavailable", "回复未完成，请重新核对对话");
  const round = Math.max(completed, previous.round + 1);
  if (text && purpose === "people") entries = latestPerson(entries, previous.entries.length);
  return { conversationId: previous.conversationId, round, entries };
}
