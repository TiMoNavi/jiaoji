"use client";

/** 主办方的名单：传表、对列、选核验方式、发核验码、确认申请（18 第 2 节）。 */
import {
  ROSTER_MAX_BYTES,
  type RosterField,
  type RosterIssue,
  type RosterMapping,
  type RosterMethod,
  type RosterOverview,
} from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure, errorText } from "./api";

const FIELDS: [RosterField, string][] = [
  ["name", "姓名"],
  ["phone", "手机号"],
  ["email", "邮箱"],
  ["student_id", "学号"],
  ["duty", "角色（嘉宾、评委、工作人员）"],
  ["org", "单位"],
  ["major", "专业"],
  ["title", "职务"],
  ["intro", "简介"],
  ["research", "研究方向"],
  ["offer", "能提供"],
];

export const METHOD_NAMES: Record<RosterMethod, string> = {
  phone: "手机号",
  email: "邮箱",
  student_code: "学号 + 核验码",
  student: "只用学号（要你逐个确认）",
  link: "个人链接",
};

const DUTY_NAMES: Record<string, string> = { guest: "嘉宾", judge: "评委", staff: "工作人员" };

interface Draft {
  filename: string;
  content: string;
  columns: string[];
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

export function RosterManager({ eventId, code }: { eventId: string; code: string }) {
  const base = `/events/${eventId}/roster`;
  const [overview, setOverview] = useState<RosterOverview | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [methods, setMethods] = useState<RosterMethod[]>(["phone"]);
  const [informed, setInformed] = useState(false);
  const [issues, setIssues] = useState<RosterIssue[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<RosterOverview>(base).then(
        (value) => {
          setOverview(value);
          if (value.methods.length) setMethods(value.methods);
        },
        (failure) => setError(errorText(failure)),
      ),
    [base],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      await load();
    }
  }

  const choose = (file: File) =>
    run(async () => {
      if (file.size > ROSTER_MAX_BYTES) throw new ApiFailure("validation_failed", "文件最多 5 MB");
      const upload = { filename: file.name, content: await toBase64(file) };
      const preview = await api<{ columns: string[]; total: number; suggested: RosterMapping }>(
        `${base}/preview`,
        "POST",
        upload,
      );
      setIssues([]);
      setDraft({ ...upload, ...preview, mapping: preview.suggested });
    });

  const importDraft = (value: Draft) =>
    run(async () => {
      const result = await api<{
        added: number;
        updated: number;
        skipped: number;
        issues: RosterIssue[];
      }>(`${base}/import`, "POST", {
        filename: value.filename,
        content: value.content,
        mapping: value.mapping,
        methods,
        informed: true,
      });
      setDraft(null);
      setInformed(false);
      setIssues(result.issues);
      setMessage(
        `新增 ${result.added} 人，更新 ${result.updated} 人` +
          (result.skipped ? `，${result.skipped} 人已认领、没有改动` : ""),
      );
    });

  const issue = (kind: "code" | "link") =>
    run(async () => {
      const { items } = await api<{
        items: { name: string; student_id: string | null; secret: string }[];
      }>(`${base}/credentials`, "POST", { kind });
      download(kind === "code" ? "核验码.csv" : "个人链接.csv", [
        ["姓名", "学号", kind === "code" ? "核验码" : "链接"],
        ...items.map((item) => [
          item.name,
          item.student_id ?? "",
          kind === "code"
            ? item.secret
            : `${window.location.origin}/e/${code}?roster=${item.secret}`,
        ]),
      ]);
      setMessage("已下载。这份文件只生成这一次，重新生成会让旧的失效。");
    });

  return (
    <section className="act-card" id="event-roster">
      <header>
        <h2>名单</h2>
        {overview && overview.total > 0 && (
          <span className="act-hint">
            共 {overview.total} 人，已认领 {overview.claimed}
            {overview.awaiting > 0 && `，等你确认 ${overview.awaiting}`}
          </span>
        )}
      </header>
      <p className="act-hint">
        上传 Excel 或 CSV。名单上的人凭邀请码加下面选的方式核验，带出资料。
      </p>

      {overview && overview.total > 0 && (
        <label className="ap-field-row">
          <span>
            <b>核验通过后</b>
            <small>
              {overview.admits
                ? "直接入场，不受审批、名额和报名截止限制"
                : "只帮本人填资料，能不能进场仍按报名设置；名单里的嘉宾、评委身份不会自动给。活动设为“仅限名单”时照常入场"}
            </small>
          </span>
          <select
            className="ap-select"
            value={overview.admits ? "admit" : "prefill"}
            disabled={busy}
            onChange={(event) =>
              void run(() => api(base, "PATCH", { admits: event.target.value === "admit" }))
            }
          >
            <option value="admit">直接入场</option>
            <option value="prefill">只帮着填资料</option>
          </select>
        </label>
      )}

      <label className="ev-ghost">
        {busy && !draft ? "处理中…" : "选择名单文件"}
        <input
          type="file"
          hidden
          accept=".xlsx,.csv"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void choose(file);
          }}
        />
      </label>

      {draft && (
        <form
          className="act-add act-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void importDraft(draft);
          }}
        >
          <p>
            {draft.filename}：{draft.total} 行。核对每一列是什么：
          </p>
          {draft.columns.map((column, index) => (
            <label key={`${index}-${column}`}>
              {column || `第 ${index + 1} 列`}
              <select
                value={draft.mapping[column] ?? ""}
                onChange={(event) => {
                  const mapping = { ...draft.mapping };
                  const field = event.target.value as RosterField | "";
                  if (field) mapping[column] = field;
                  else delete mapping[column];
                  setDraft({ ...draft, mapping });
                }}
              >
                <option value="">不导入</option>
                {FIELDS.map(([field, label]) => (
                  <option key={field} value={field}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <p>核验方式（可以多选）：</p>
          {(Object.keys(METHOD_NAMES) as RosterMethod[]).map((method) => (
            <label key={method}>
              <input
                type="checkbox"
                checked={methods.includes(method)}
                onChange={(event) =>
                  setMethods(
                    event.target.checked
                      ? [...methods, method]
                      : methods.filter((item) => item !== method),
                  )
                }
              />
              {METHOD_NAMES[method]}
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={informed}
              onChange={(event) => setInformed(event.target.checked)}
            />
            我已告知名单上的人，他们的信息会用于本次活动
          </label>
          <button
            type="submit"
            className="ev-primary"
            disabled={busy || !informed || !methods.length}
          >
            {busy ? "导入中…" : "导入"}
          </button>
          <button type="button" className="ap-link" onClick={() => setDraft(null)}>
            取消
          </button>
        </form>
      )}

      {message && <p role="status">{message}</p>}
      {issues.map((item) => (
        <p key={item.row} className="ev-error">
          第 {item.row} 行：{item.message}
        </p>
      ))}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}

      {overview && overview.total > 0 && (
        <>
          <div className="act-row">
            {overview.methods.includes("student_code") && (
              <button
                type="button"
                className="ev-ghost"
                disabled={busy}
                onClick={() => void issue("code")}
              >
                生成核验码
              </button>
            )}
            {overview.methods.includes("link") && (
              <button
                type="button"
                className="ev-ghost"
                disabled={busy}
                onClick={() => void issue("link")}
              >
                生成个人链接
              </button>
            )}
          </div>
          {overview.entries.map((entry) => (
            <p key={entry.id} className="act-hint">
              <b>{entry.name}</b>{" "}
              {[
                entry.student_id,
                entry.phone_tail && `尾号 ${entry.phone_tail}`,
                ...entry.duties.map((duty) => DUTY_NAMES[duty] ?? duty),
                entry.status === "claimed"
                  ? `已认领：${entry.claimant}`
                  : entry.status === "awaiting"
                    ? `${entry.claimant} 申请认领`
                    : "未认领",
              ]
                .filter(Boolean)
                .join(" · ")}
              {entry.status === "awaiting" &&
                (["approve", "reject"] as const).map((decision) => (
                  <button
                    key={decision}
                    type="button"
                    className="ap-link"
                    disabled={busy}
                    onClick={() =>
                      void run(() => api(`${base}/entries/${entry.id}/${decision}`, "POST"))
                    }
                  >
                    {decision === "approve" ? "是本人" : "不是"}
                  </button>
                ))}
            </p>
          ))}
          <button
            type="button"
            className="ap-link"
            disabled={busy}
            onClick={() => {
              if (window.confirm("删掉整份名单？已经入场的人不受影响。")) {
                void run(() => api(base, "DELETE"));
              }
            }}
          >
            删除名单
          </button>
        </>
      )}
    </section>
  );
}
