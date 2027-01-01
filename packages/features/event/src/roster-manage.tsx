"use client";

/** 主办方的名单：传表、对列、选核验方式、发核验码、确认申请（18 第 2 节）。 */
import type { OwnedEvent, RosterField, RosterMethod, RosterOverview } from "@jiaoji/schema";
import { CloudState } from "@jiaoji/web-kit/sky";
import { api } from "@jiaoji/api-client";
import { useState } from "react";
import { duplicateRows, mappingProblem } from "./enrollment/roster-review";
import { awaitingStatus, RosterApplications } from "./roster-applications";
import { directNotice, prefillNotice } from "./enrollment-rules";
import {
  METHOD_NAMES,
  previewFile,
  importDraft,
  issueCredentials,
  configureRoster,
} from "./roster-data";
import type { Draft, RosterState } from "./roster-data";
import "./roster-manage.css";
export { METHOD_NAMES };
const FIELDS: [RosterField, string][] = [
  ["name", "姓名"],
  ["phone", "手机号"],
  ["email", "邮箱"],
  ["student_id", "学号"],
  ["class_name", "班级"],
  ["duty", "角色（嘉宾、评委、工作人员）"],
  ["org", "单位"],
  ["major", "专业"],
  ["title", "职务"],
  ["intro", "简介"],
  ["research", "研究方向"],
  ["offer", "能提供"],
];
const DUTY_NAMES: Record<string, string> = { guest: "嘉宾", judge: "评委", staff: "工作人员" };

function RosterFile({ roster }: { roster: RosterState }) {
  const { busy, draft } = roster;
  return (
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
          if (file) void previewFile(roster, file);
        }}
      />
    </label>
  );
}

type DraftProps = { roster: RosterState; draft: Draft };
function ColumnMapping({ roster, draft }: DraftProps) {
  const { setDraft } = roster;
  return (
    <>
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
    </>
  );
}

function VerificationMethods({ roster }: { roster: RosterState }) {
  const { methods, setMethods } = roster;
  return (
    <>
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
    </>
  );
}

type PurposeProps = {
  only: boolean;
  admits: boolean;
  busy: boolean;
  change: (admits: boolean) => void;
};

function RosterPurpose({ only, admits, busy, change }: PurposeProps) {
  return (
    <div className="ap-field">
      <label className="ap-field-row">
        核验通过后
        <select
          className="ap-select"
          value={admits ? "admit" : "prefill"}
          disabled={busy || (only && admits)}
          onChange={(event) => change(event.target.value === "admit")}
        >
          <option value="admit">直接入场</option>
          <option value="prefill" disabled={only}>
            只填资料
          </option>
        </select>
      </label>
      <p className="act-hint">{admits ? directNotice : prefillNotice}</p>
      {only && (
        <p className="act-hint">
          选“只限名单”时，核验通过后须直接入场。要改为“只填资料”，请先在设置里改“谁能来”。
        </p>
      )}
    </div>
  );
}

function Checklist({ draft, problem }: { draft: Draft; problem: string }) {
  const repeats = duplicateRows(draft);
  return (
    <>
      <p className="act-hint">
        已对应 {Object.keys(draft.mapping).length} 列。导入时将核对整份名单，重复项不导入。
      </p>
      {repeats.length > 0 && (
        <p role="status" className="ev-error">
          前 {draft.sample?.length} 行样例中，文件第 {repeats.join("、")}{" "}
          行可能重复。请核对所选的姓名、单位或核验列。
        </p>
      )}
      {problem && (
        <p role="status" className="ev-error">
          {problem}
        </p>
      )}
    </>
  );
}

function ImportForm({ roster, draft, only }: DraftProps & { only: boolean }) {
  const [direct, setDirect] = useState(roster.overview?.admits ?? true);
  const admits = only || direct;
  const { informed, setInformed, busy, methods, setDraft } = roster;
  const problem = mappingProblem(draft.mapping, methods);
  return (
    <form
      className="act-add act-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem && informed && !busy) void importDraft(roster, draft, admits);
      }}
    >
      <ColumnMapping roster={roster} draft={draft} />
      <VerificationMethods roster={roster} />
      <Checklist draft={draft} problem={problem} />
      <RosterPurpose only={only} admits={admits} busy={busy} change={setDirect} />
      <label>
        <input
          type="checkbox"
          checked={informed}
          onChange={(event) => setInformed(event.target.checked)}
        />
        我已告知名单上的人，他们的信息会用于本次活动
      </label>
      <button type="submit" className="ev-primary" disabled={busy || !informed || !!problem}>
        {busy ? "导入中…" : "导入"}
      </button>
      <button type="button" className="ap-link" onClick={() => setDraft(null)}>
        取消
      </button>
    </form>
  );
}

type CredentialsProps = { roster: RosterState; code: string | null; overview: RosterOverview };
function Credentials({ roster, code, overview }: CredentialsProps) {
  const { busy } = roster;
  if (!overview.methods.some((method) => method === "student_code" || method === "link"))
    return null;
  if (!code) return <p className="act-hint">发布后可生成核验码或个人链接。</p>;
  return (
    <div className="act-row">
      <p className="act-hint">生成后请妥善保存。再次生成会使原有的同类凭据失效。</p>
      {overview.methods.includes("student_code") && (
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => void issueCredentials(roster, code, "code")}
        >
          生成核验码
        </button>
      )}
      {overview.methods.includes("link") && (
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => void issueCredentials(roster, code, "link")}
        >
          生成个人链接
        </button>
      )}
    </div>
  );
}

type EntryProps = { entry: RosterOverview["entries"][number]; roster: RosterState; ended: boolean };
function RosterEntry({ entry, roster, ended }: EntryProps) {
  const status = {
    claimed: entry.claimant ? `已认领：${entry.claimant}` : "已认领",
    awaiting: awaitingStatus(entry, ended),
    unclaimed: "未认领",
  };
  // 仅凭学号不能授予评委等职责，名单上的标记不代表实际授予结果。
  const markOnly =
    !roster.overview?.admits ||
    roster.overview.methods.includes("student") ||
    entry.status === "awaiting";
  const duties = entry.duties.map((duty) => {
    const label = DUTY_NAMES[duty] ?? duty;
    return markOnly ? `名单标记“${label}”` : label;
  });
  return (
    <tbody>
      <tr>
        <th scope="row">{entry.name}</th>
        <td data-empty={(!entry.student_id && !entry.phone_tail) || undefined}>
          {entry.student_id && <span>学号 {entry.student_id}</span>}
          {entry.phone_tail && <span>尾号 {entry.phone_tail}</span>}
          {!entry.student_id && !entry.phone_tail && "—"}
        </td>
        <td data-empty={!duties.length || undefined}>{duties.join("、") || "—"}</td>
        <td>{status[entry.status]}</td>
      </tr>
      {entry.status === "awaiting" && (
        <tr>
          <td colSpan={4} className="roster-applications">
            <RosterApplications {...{ entry, roster, ended }} />
          </td>
        </tr>
      )}
    </tbody>
  );
}

type TableProps = { roster: RosterState; pending?: boolean; ended?: boolean };
function RosterTable({ roster, pending = false, ended = false }: TableProps) {
  const entries = roster.overview?.entries.filter((row) => (row.status === "awaiting") === pending);
  if (!entries?.length) return null;
  return (
    <table className="roster-table" aria-label={pending ? "名单核对申请" : "名单明细"}>
      <thead>
        <tr>
          <th scope="col">姓名</th>
          <th scope="col">学号或手机尾号</th>
          <th scope="col">名单角色</th>
          <th scope="col">认领状态</th>
        </tr>
      </thead>
      {entries.map((entry) => (
        <RosterEntry key={entry.id} {...{ entry, roster, ended }} />
      ))}
    </table>
  );
}

function RosterMessages({ message, issues, error }: RosterState) {
  return (
    <>
      {message && <p role="status">{message}</p>}
      {issues.map((item) => (
        <p key={item.row} className="ev-error">
          第 {item.row} 行：{item.message}
        </p>
      ))}
      {error && (
        <CloudState compact role="alert" className="ev-error">
          {error}
        </CloudState>
      )}
    </>
  );
}

function ExistingRoster({ roster, overview, code, only }: CredentialsProps & { only: boolean }) {
  const { busy, run, base } = roster;
  return (
    <>
      {!roster.draft && (
        <RosterPurpose
          only={only}
          busy={busy}
          admits={overview.admits}
          change={(admits) => void configureRoster(roster, { admits })}
        />
      )}
      <Credentials roster={roster} code={code} overview={overview} />
      <RosterTable roster={roster} />
      <button
        type="button"
        className="ap-link"
        disabled={busy || (only && !!code)}
        onClick={() => {
          if (window.confirm("删掉整份名单？已经入场的人不受影响。")) {
            void run(() => api(base, "DELETE", undefined, AbortSignal.timeout(15000)));
          }
        }}
      >
        删除名单
      </button>
    </>
  );
}

type ManagerProps = { event: OwnedEvent; roster: RosterState; ended: boolean };
export function RosterManager({ event, roster, ended }: ManagerProps) {
  const { overview, draft } = roster;
  const only = event.join_policy === "roster";
  return (
    <section className="act-card" id="event-roster">
      <header>
        <h2>名单</h2>
        {overview && overview.total > 0 && (
          <span className="act-hint">
            共 {overview.total} 人，已认领 {overview.claimed}
            {overview.awaiting > 0 &&
              `，${ended ? "未核对" : "待核对"} ${overview.awaiting} 份申请`}
          </span>
        )}
      </header>
      <RosterMessages {...roster} />
      {roster.readError && !roster.readBlocked && (
        <button type="button" className="ev-ghost" onClick={() => void roster.retry()}>
          重试读取名单
        </button>
      )}
      {!overview && !roster.readError && (
        <CloudState compact role="status">
          正在读取名单…
        </CloudState>
      )}
      <RosterTable roster={roster} pending ended={ended} />
      {overview && (
        <CloudState pose="card" compact={!!overview.total || !!draft}>
          上传 Excel 或 CSV，最多 2,000 行、5 MB。请先核对列名、重复提示和名单用途。
        </CloudState>
      )}
      {overview && <RosterFile roster={roster} />}
      {draft && <ImportForm roster={roster} draft={draft} only={only} />}
      {overview && overview.total > 0 && (
        <ExistingRoster roster={roster} overview={overview} code={event.code} only={only} />
      )}
    </section>
  );
}
