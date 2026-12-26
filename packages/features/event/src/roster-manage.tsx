"use client";

/** 主办方的名单：传表、对列、选核验方式、发核验码、确认申请（18 第 2 节）。 */
import type { OwnedEvent, RosterField, RosterMethod, RosterOverview } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { useState } from "react";
import { directNotice, prefillNotice } from "./enrollment-rules";
import {
  METHOD_NAMES,
  previewFile,
  importDraft,
  issueCredentials,
  configureRoster,
} from "./roster-data";
import type { Draft, RosterState } from "./roster-data";
export { METHOD_NAMES };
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
        <p className="act-hint">仅限名单时必须直接入场。要改为只填资料，请先修改报名方式。</p>
      )}
    </div>
  );
}

function ImportForm({ roster, draft, only }: DraftProps & { only: boolean }) {
  const [direct, setDirect] = useState(roster.overview?.admits ?? true);
  const admits = only || direct;
  const { informed, setInformed, busy, methods, setDraft } = roster;
  return (
    <form
      className="act-add act-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void importDraft(roster, draft, admits);
      }}
    >
      <ColumnMapping roster={roster} draft={draft} />
      <VerificationMethods roster={roster} />
      <RosterPurpose only={only} admits={admits} busy={busy} change={setDirect} />
      <label>
        <input
          type="checkbox"
          checked={informed}
          onChange={(event) => setInformed(event.target.checked)}
        />
        我已告知名单上的人，他们的信息会用于本次活动
      </label>
      <button type="submit" className="ev-primary" disabled={busy || !informed || !methods.length}>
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

type EntryProps = { entry: RosterOverview["entries"][number]; roster: RosterState };
function reviewEntry({ base, run }: RosterState, id: string, decision: "approve" | "reject") {
  return run(() =>
    api(`${base}/entries/${id}/${decision}`, "POST", undefined, AbortSignal.timeout(15000)),
  );
}

function RosterEntry({ entry, roster }: EntryProps) {
  const { busy } = roster;
  return (
    <p className="act-hint">
      <b>{entry.name}</b>{" "}
      {[
        entry.student_id,
        entry.phone_tail && `尾号 ${entry.phone_tail}`,
        ...entry.duties.map((duty) =>
          roster.overview?.admits
            ? (DUTY_NAMES[duty] ?? duty)
            : `名单标记“${DUTY_NAMES[duty] ?? duty}”`,
        ),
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
            onClick={() => void reviewEntry(roster, entry.id, decision)}
          >
            {decision === "approve" ? "是本人" : "不是"}
          </button>
        ))}
    </p>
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
        <p role="alert" className="ev-error">
          {error}
        </p>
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
      {overview.entries.map((entry) => (
        <RosterEntry key={entry.id} roster={roster} entry={entry} />
      ))}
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

export function RosterManager({ event, roster }: { event: OwnedEvent; roster: RosterState }) {
  const { overview, draft } = roster;
  const only = event.join_policy === "roster";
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
      <p className="act-hint">上传 Excel 或 CSV，核对列名和用途后再导入。</p>
      {overview && <RosterFile roster={roster} />}
      {!overview && roster.error && (
        <button type="button" className="ev-ghost" onClick={() => void roster.retry()}>
          重试读取名单
        </button>
      )}
      {draft && <ImportForm roster={roster} draft={draft} only={only} />}
      <RosterMessages {...roster} />
      {overview && overview.total > 0 && (
        <ExistingRoster roster={roster} overview={overview} code={event.code} only={only} />
      )}
    </section>
  );
}
