import {
  ROSTER_MAX_BYTES,
  type RosterIssue,
  type RosterMapping,
  type RosterMethod,
  type RosterOverview,
  type RosterSettings,
} from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { useResource } from "./manage/resources";

export const METHOD_NAMES: Record<RosterMethod, string> = {
  phone: "手机号",
  email: "邮箱",
  student_code: "学号 + 核验码",
  student: "只用学号（要你逐个确认）",
  link: "个人链接",
};

export interface Draft {
  filename: string;
  content: string;
  columns: string[];
  sample?: string[][];
  total: number;
  mapping: RosterMapping;
}

function toBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new ApiFailure("internal", "文件读不出来"));
    reader.readAsDataURL(file);
  });
}

/** 开头是公式符号的格子加引号，Excel 打开时不执行 */
const csvCell = (value: string) =>
  `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

function download(filename: string, rows: string[][]) {
  const text = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function rosterMethods(
  overview: Pick<RosterOverview, "methods"> | null,
  chosen?: RosterMethod[],
): RosterMethod[] {
  return chosen ?? (overview?.methods.length ? overview.methods : ["phone"]);
}

function useImportDraft(denied: boolean) {
  const [draft, recordDraft] = useState<Draft | null>(null);
  const [chosen, setMethods] = useState<RosterMethod[]>();
  const [informed, setInformed] = useState(false);
  const [issues, setIssues] = useState<RosterIssue[]>([]);
  const [message, setMessage] = useState("");
  const setDraft = useCallback((next: Draft | null) => {
    if (!next) setMethods(undefined);
    recordDraft(next);
  }, []);
  useEffect(() => {
    if (!denied) return;
    setDraft(null);
    setInformed(false);
    setIssues([]);
    setMessage("");
  }, [denied, setDraft]);
  return {
    draft: denied ? null : draft,
    setDraft,
    chosen,
    setMethods,
    informed,
    setInformed,
    issues: denied ? [] : issues,
    setIssues,
    message,
    setMessage,
  };
}

function accessDenied(code?: ApiFailure["code"]) {
  return !!code && ["gone", "forbidden", "not_found", "unauthorized"].includes(code);
}

function useRosterState(base: string) {
  const {
    data,
    load,
    refresh,
    deny,
    error: readError,
    errorCode,
  } = useResource<RosterOverview>(base);
  const overview = data ?? null;
  const [busy, setBusy] = useState(false);
  const [issue, setError] = useState("");
  const error = [readError, issue].filter(Boolean).join(" ");
  const { chosen, ...form } = useImportDraft(!overview && !!error);
  return {
    ...form,
    overview,
    deny,
    load,
    refresh,
    readError,
    readBlocked: accessDenied(errorCode),
    methods: rosterMethods(overview, chosen),
    busy,
    setBusy,
    error,
    setError,
  };
}

export function useRoster(eventId: string) {
  const base = `/events/${eventId}/roster`;
  const state = useRosterState(base);
  const { load, setError, setBusy, setMessage } = state;
  async function run(work: () => Promise<unknown>) {
    if (state.busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (failure) {
      if (failure instanceof ApiFailure && accessDenied(failure.code))
        state.deny(errorText(failure));
      setError(errorText(failure));
    } finally {
      await load();
      setBusy(false);
    }
  }
  // 重试未成功时仍须禁用旧申请的确认和拒绝。
  return { ...state, base, run, retry: state.refresh };
}

export type RosterState = ReturnType<typeof useRoster>;

export function configureRoster({ base, run }: RosterState, settings: RosterSettings) {
  return run(() => api(base, "PATCH", settings, AbortSignal.timeout(15000)));
}

export function previewFile(
  { run, base, setIssues, setDraft, setInformed }: RosterState,
  file: File,
) {
  return run(async () => {
    if (file.size > ROSTER_MAX_BYTES) throw new ApiFailure("validation_failed", "文件最多 5 MB");
    const upload = { filename: file.name, content: await toBase64(file) };
    const preview = await api<{
      columns: string[];
      sample: string[][];
      total: number;
      suggested: RosterMapping;
    }>(`${base}/preview`, "POST", upload, AbortSignal.timeout(30000));
    setIssues([]);
    setInformed(false);
    setDraft({ ...upload, ...preview, mapping: preview.suggested });
  });
}

export function importDraft(
  { run, base, setDraft, setInformed, setIssues, setMessage, methods }: RosterState,
  value: Draft,
  admits: boolean,
) {
  return run(async () => {
    const result = await api<{
      added: number;
      updated: number;
      skipped: number;
      issues: RosterIssue[];
    }>(
      `${base}/import`,
      "POST",
      {
        filename: value.filename,
        content: value.content,
        mapping: value.mapping,
        methods,
        admits,
        informed: true,
      },
      AbortSignal.timeout(30000),
    );
    setDraft(null);
    setInformed(false);
    setIssues(result.issues);
    setMessage(
      `新增 ${result.added} 人，更新 ${result.updated} 人` +
        (result.skipped ? `，${result.skipped} 人已认领、没有改动` : ""),
    );
  });
}

export function issueCredentials(
  { run, base, setMessage }: RosterState,
  code: string,
  kind: "code" | "link",
) {
  return run(async () => {
    const { items } = await api<{
      items: { name: string; student_id: string | null; secret: string }[];
    }>(`${base}/credentials`, "POST", { kind }, AbortSignal.timeout(30000));
    download(kind === "code" ? "核验码.csv" : "个人链接.csv", [
      ["姓名", "学号", kind === "code" ? "核验码" : "链接"],
      ...items.map((item) => [
        item.name,
        item.student_id ?? "",
        kind === "code" ? item.secret : `${window.location.origin}/e/${code}?roster=${item.secret}`,
      ]),
    ]);
    setMessage("已下载。这份文件只生成这一次，重新生成会让旧的失效。");
  });
}
