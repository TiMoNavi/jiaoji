import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { SharingFeedback, type CompletedShareAction, type ShareIntention } from "@jiaoji/schema";
import { confirmPublication, type ShareSource, type sharingScope } from "./publication";

type Command = ShareIntention | CompletedShareAction["action"] | "read";
type FeedbackState = {
  result?: SharingFeedback;
  pending?: Command;
  error?: string;
  retry?: Command;
};
export type Scope = ReturnType<typeof sharingScope> & {
  requested?: string;
  select?: (id: string) => void;
  retry?: () => void;
};

async function requestFeedback(
  id: string,
  source: ShareSource | null,
  command: Command,
  signal: AbortSignal,
) {
  const path = "/match/events/" + id + "/sharing";
  const send = async (method: string, body?: unknown, suffix = "") => {
    const data = await api(path + suffix, method, body, signal);
    const result = SharingFeedback.safeParse(data);
    if (!result.success) throw new Error("反馈暂时无法核对，请重试");
    return result.data;
  };
  if (command === "read") return send("GET");
  if (typeof command !== "string") return send("PUT", command);
  // 用户确认保存或已经分享时，公开范围可能已在另一个窗口改变。
  const current = source && (await confirmPublication(source));
  if (!current || signal.aborted) throw new Error("公开主页已变化，请刷新后再核对分享记录");
  return send(
    "POST",
    { action: command, published_at: current.profile.meta.updatedAt },
    "/actions",
  );
}

function useRecords(scope: Scope, source: ShareSource | null) {
  const [state, setState] = useState<FeedbackState>({});
  const active = useRef<AbortController | null>(null);
  const id = scope.event?.id;
  const version = JSON.stringify([id, source]);
  useEffect(() => {
    setState({});
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [version]);
  async function record(command: Command) {
    if (!id || active.current) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    active.current = controller;
    setState((previous) => ({ result: previous.result, pending: command }));
    try {
      const result = await requestFeedback(id, source, command, signal);
      if (!controller.signal.aborted) setState({ result });
    } catch (error) {
      if (!controller.signal.aborted)
        setState((previous) => ({
          result: previous.result,
          error: errorText(error),
          retry: command,
        }));
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  return { ...state, record, version };
}

function useConfirmedActions(records: ReturnType<typeof useRecords>, canConfirm: boolean) {
  const [download, setDownload] = useState<string>();
  const [copy, setCopy] = useState<string>();
  const { version } = records;
  useEffect(() => {
    setDownload(undefined);
    setCopy(undefined);
  }, [version]);
  useEffect(() => {
    // 收起反馈窗口时，读取或保存答案可能还在路上。等前一次完成再记录这次成功复制。
    if (copy !== version || records.pending) return;
    setCopy(undefined);
    void records.record("copied");
  }, [copy, version, records]);
  function completed(action: "copied" | "saved") {
    if (!canConfirm) return;
    if (action === "copied") {
      if (records.pending) setCopy(version);
      else void records.record(action);
    }
    // 浏览器能确认完成了导出，却无法得知用户是否真的保存了下载文件。
    if (action === "saved") setDownload(version);
  }

  return { canConfirm, completed, downloaded: download === version };
}

export function useShareFeedback(scope: Scope, source: ShareSource | null) {
  const records = useRecords(scope, source);
  const [open, setOpen] = useState(false);
  const actions = useConfirmedActions(records, !!source && !!scope.event);
  useEffect(() => {
    if (open && scope.event && !records.result && !records.pending && !records.error)
      void records.record("read");
  }, [open, records, scope.event]);
  return {
    ...records,
    scope,
    open,
    show: () => setOpen(true),
    close: () => setOpen(false),
    ...actions,
  };
}
export type ShareFeedback = ReturnType<typeof useShareFeedback>;
