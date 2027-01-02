import { createContext, useEffect, useRef, useState } from "react";
import { prepareMaterialReceipts } from "@jiaoji/web-kit/lib/materials";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import type { Attachment } from "@jiaoji/web-kit/components/flow/composer";
import { interviewMessage, type InterviewFile } from "@/lib/interview-sources";
import type { Interview } from "./use-interview";

export type Submission = {
  scope: string;
  files: InterviewFile[];
  text: string;
  sent?: () => void;
  manage?: boolean;
};

type OpenUpload = (files: InterviewFile[], sent: () => void) => void;
export const InterviewUploadContext = createContext<OpenUpload | null>(null);

function useCurrent(interview: Interview) {
  const { account, thread } = interview;
  const scope =
    account && thread.conversationId
      ? `${account.id}:${thread.conversationId}:${thread.round}`
      : "";
  const current = useRef("");
  useEffect(() => {
    current.current = scope;
    return () => {
      current.current = "";
    };
  }, [scope]);
  return { scope, valid: () => !!scope && current.current === scope };
}

type Current = ReturnType<typeof useCurrent>;

function completion(interview: Interview, current: Current) {
  return (pending: Submission, count: number) => {
    if (!current.valid() || pending.scope !== current.scope) return;
    if (pending.manage) return;
    const photos = pending.files.filter((file) => file.kind === "photo").length;
    const message = interviewMessage(hideContacts(pending.text), count, photos);
    if (!message) return;
    pending.sent?.();
    void interview.thread.send(message);
  };
}

function capture(interview: Interview, current: Current, review: (item: Submission) => void) {
  const { thread, setProgress, busy } = interview;
  return async (text: string, files: Attachment[], restoreText: () => void) => {
    if (busy || !current.valid()) return;
    try {
      const { ready, problems } = await prepareMaterialReceipts(files, (message) => {
        if (current.valid()) setProgress(message);
      });
      if (!current.valid()) return;
      if (problems.length) {
        // 通知会进入对话历史，不能把带查询参数的链接或文件名放进去。
        thread.notice(
          `有 ${problems.length} 项资料提交失败或读取超时，请检查格式和网络，稍后重试。`,
        );
      }
      if (!ready.length) restoreText();
      if (ready.length)
        review({
          scope: current.scope,
          text,
          files: ready.map(({ entry, id, kind }) => ({ id, kind, name: entry.name })),
        });
    } catch {
      if (current.valid()) {
        restoreText();
        thread.notice("资料暂时无法读取，请检查网络后重试。");
      }
    } finally {
      setProgress("");
    }
  };
}

export function useInterviewFiles(interview: Interview) {
  const current = useCurrent(interview);
  const [pending, setPending] = useState<Submission>();
  const [visible, setVisible] = useState(false);
  const active = pending?.scope === current.scope ? pending : undefined;
  const finish = completion(interview, current);
  function review(item: Submission) {
    if (!current.valid()) return;
    if (!item.manage && item.files.every((file) => file.kind === "photo")) return finish(item, 0);
    setPending(item);
    setVisible(true);
  }
  const card: OpenUpload = (files, sent) => review({ files, sent, scope: current.scope, text: "" });
  return {
    card,
    send: capture(interview, current, review),
    pending: visible ? active : undefined,
    label: active && !active.manage ? "继续确认" : "访谈资料",
    enabled: !!current.scope && !interview.busy,
    open: () => review(active ?? { files: [], scope: current.scope, text: "", manage: true }),
    close: () => {
      // 上传卡片仍能增删文件，重新打开时从卡片取最新列表。
      if (active?.sent || active?.manage) setPending(undefined);
      setVisible(false);
    },
    saved(count: number) {
      if (!active || !current.valid()) return;
      setVisible(false);
      setPending(undefined);
      void interview.draft.refresh();
      finish(active, count);
    },
  };
}

export type InterviewFiles = ReturnType<typeof useInterviewFiles>;
