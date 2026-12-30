import {
  ROSTER_MAX_BYTES,
  type RosterIssue,
  type RosterMapping,
  type RosterMethod,
  type RosterOverview,
  type RosterSettings,
} from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";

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

function useRosterState() {
  const [overview, setOverview] = useState<RosterOverview | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [methods, setMethods] = useState<RosterMethod[]>(["phone"]);
  const [informed, setInformed] = useState(false);
  const [issues, setIssues] = useState<RosterIssue[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return {
    overview,
    setOverview,
    draft,
    setDraft,
    methods,
    setMethods,
    informed,
    setInformed,
    issues,
    setIssues,
    message,
    setMessage,
    busy,
    setBusy,
    error,
    setError,
  };
}

function useOverview(base: string, state: ReturnType<typeof useRosterState>) {
  const { setOverview, setMethods, setError } = state;
  const version = useRef(0);
  const load = useCallback(
    (syncMethods = true) => {
      const revision = ++version.current;
      return api<RosterOverview>(base, "GET", undefined, AbortSignal.timeout(15000)).then(
        (value) => {
          if (version.current !== revision) return;
          setOverview(value);
          if (syncMethods) setMethods(value.methods.length ? value.methods : ["phone"]);
        },
        (failure) => {
          if (version.current !== revision) return;
          setOverview(null);
          setError(errorText(failure));
        },
      );
    },
    [base, setError, setMethods, setOverview],
  );
  useEffect(() => {
    void load();
    return () => {
      version.current++;
    };
  }, [load]);

  return load;
}

export function useRoster(eventId: string) {
  const base = `/events/${eventId}/roster`;
  const state = useRosterState();
  const load = useOverview(base, state);
  const { setError, setBusy, setMessage } = state;
  async function run(work: () => Promise<unknown>) {
    if (state.busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    let completed = false;
    try {
      await work();
      completed = true;
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      // 重试导入时保留已选的核验方式，不用重新勾选。
      await load(completed || !state.draft);
      setBusy(false);
    }
  }
  const retry = () => {
    setError("");
    return load();
  };
  const refresh = useCallback(() => load(false), [load]);
  return { ...state, base, run, retry, refresh };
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
