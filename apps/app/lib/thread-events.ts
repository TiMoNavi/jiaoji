import { isPeopleDirective } from "@jiaoji/feature-discovery/directive-view";
import type { PeopleDirective } from "@jiaoji/feature-discovery/directive-view";
import { isProfileDirective } from "@jiaoji/feature-profile/directives";
import type { ProfileDirective } from "@jiaoji/feature-profile/directives";
import type { ChoiceOption, Entry } from "./agent";

type EventData = Record<string, unknown>;
// 只把本轮最后一次打开请求交给视图。回放不会生成这个一次性的动作。
export function latestPerson(entries: Entry[], start: number) {
  const latest = entries
    .slice(start)
    .findLast((entry) => entry.kind === "ui" && entry.directive.tool === "ui.open_person");
  let pending = true;
  function claimOpen() {
    const valid = pending;
    pending = false;
    return valid;
  }
  return entries.map((entry) => {
    if (entry.kind !== "ui") return entry;
    if (entry === latest) return { ...entry, claimOpen };
    return entry.claimOpen ? { ...entry, claimOpen: undefined } : entry;
  });
}

type Output = {
  counter: { current: number };
  patch: (change: (entries: Entry[]) => Entry[]) => void;
  opts: { current: { onToolFinished?: (tool: string, ok: boolean) => void } };
};

function appendText({ patch, counter }: Output, data: EventData) {
  const messageId = String(data.message_id);
  const delta = String(data.delta ?? "");
  // 第一段文字到了才建这条，这样它排在前面的工具卡片后面
  patch((entries) => {
    const at = entries.findIndex((entry) => entry.kind === "ai" && entry.messageId === messageId);
    if (at === -1)
      return [...entries, { id: ++counter.current, kind: "ai", messageId, text: delta }];
    return entries.map((entry, i) =>
      i === at && entry.kind === "ai" ? { ...entry, text: entry.text + delta } : entry,
    );
  });
}

function startTool({ patch, counter }: Output, data: EventData) {
  const tool = String(data.tool);
  // ui.* 是前端指令，由 ui.directive 渲染成卡片，不再显示成工具调用
  if (tool.startsWith("ui.")) return;
  patch((entries) => [
    ...entries,
    {
      id: ++counter.current,
      kind: "tool",
      callId: String(data.call_id),
      tool,
      summary: String(data.summary ?? ""),
      status: "running",
      startedAt: Date.now(),
    },
  ]);
}

function finishTool({ patch, opts }: Output, data: EventData) {
  const tool = String(data.tool);
  const ok = data.ok === true;
  patch((entries) =>
    entries.map((entry) =>
      entry.kind === "tool" && entry.callId === String(data.call_id)
        ? {
            ...entry,
            status: ok ? "success" : "error",
            summary: String(data.summary ?? entry.summary),
          }
        : entry,
    ),
  );
  opts.current.onToolFinished?.(tool, ok);
}

function addChoice({ patch, counter }: Output, data: EventData, round: number) {
  const args = (data.args ?? {}) as {
    question?: string;
    options?: ChoiceOption[];
    multi?: boolean;
  };
  if (!args.question || !Array.isArray(args.options) || args.options.length < 2) return;
  patch((entries) => [
    ...entries,
    {
      id: ++counter.current,
      kind: "choice",
      round,
      question: args.question!,
      options: args.options!,
      multi: args.multi === true,
    },
  ]);
}

function addUpload({ patch, counter }: Output, data: EventData, round: number) {
  // AI 请对方发资料：对话里放一张真的上传卡片（文件直传、贴链接）
  const args = (data.args ?? {}) as { kinds?: Array<"file" | "link" | "photo">; hint?: string };
  patch((entries) => [
    ...entries,
    {
      id: ++counter.current,
      kind: "upload",
      round,
      kinds: args.kinds?.length ? args.kinds : ["file", "link", "photo"],
      hint: args.hint,
    },
  ]);
}

export function applyThreadEvent(output: Output, type: string, data: EventData, round: number) {
  const { patch, counter } = output;
  if (type === "message.delta") return appendText(output, data);
  if (type === "tool.started") return startTool(output, data);
  if (type === "tool.finished") return finishTool(output, data);
  if (type === "ui.directive" && data.tool === "ui.ask_choice")
    return addChoice(output, data, round);
  if (type === "ui.directive" && data.tool === "ui.request_upload")
    return addUpload(output, data, round);
  if (type === "ui.directive" && isPeopleDirective(data)) {
    patch((entries) => [
      ...entries,
      { id: ++counter.current, kind: "ui", directive: data as PeopleDirective },
    ]);
  } else if (type === "ui.directive" && isProfileDirective(data)) {
    patch((entries) => [
      ...entries,
      { id: ++counter.current, kind: "profile-ui", round, directive: data as ProfileDirective },
    ]);
  } else if (type === "run.error") {
    patch((entries) => [
      ...entries,
      {
        id: ++counter.current,
        kind: "error",
        text: "这轮对话中断了。工具卡片里标记为完成的步骤已执行，请核对页面当前状态后再继续。",
      },
    ]);
  }
}
