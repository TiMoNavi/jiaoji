import { useState } from "react";
import type { TeamView, EntryView } from "@jiaoji/schema";
import { GapInput } from "../activity-controls";
import { parseGaps } from "../activity-state";
import { validProjectLink } from "../modules/board/state";
import type { Action } from "./actions";

type FormProps<T> = { initial?: T; busy: boolean; act: Action; close: () => void };
type Editor<T> = FormProps<T> & { eventId: string; activityId: string };
function Controls({
  busy,
  disabled,
  label,
  close,
}: {
  busy: boolean;
  disabled: boolean;
  label: string;
  close: () => void;
}) {
  return (
    <div className="ac-actions">
      <button type="submit" className="ac-primary" disabled={busy || disabled}>
        {busy ? "保存中…" : label}
      </button>
      <button type="button" className="ac-link" onClick={close} disabled={busy}>
        取消
      </button>
    </div>
  );
}
function useGaps(initial?: { gaps: string[] }) {
  const [value, onChange] = useState(initial?.gaps.join("、") ?? "");
  return { ...parseGaps(value), field: { value, onChange } };
}
export function TeamForm({ initial, busy, act, close }: Editor<TeamView>) {
  const [name, rename] = useState(initial?.name ?? "");
  const [recruiting, describe] = useState(initial?.recruiting ?? "");
  const { gaps, field, error } = useGaps(initial);
  async function save() {
    const input = { name: name.trim(), recruiting: recruiting.trim(), gaps, team_id: initial?.id };
    if (
      await act(
        initial ? "update" : "create",
        input,
        initial ? "招募信息已保存" : "已建队，队伍出现在本场组队列表里",
      )
    )
      close();
  }
  return (
    <form
      className="ac-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>{initial ? "编辑招募信息" : "建立队伍"}</h3>
      <TitleFields title={name} setTitle={rename} summary={recruiting} setSummary={describe} team />
      <GapInput {...field} hint="例如，室内导览设计、路线试走" />
      <p className="ac-muted">本场成员能看到招募信息，请勿填写联系方式。</p>
      <Controls
        busy={busy}
        disabled={!name.trim() || !!error}
        close={close}
        label={initial ? "保存招募" : "确认建队"}
      />
    </form>
  );
}

export function EntryForm({ initial, busy, act, close }: Editor<EntryView>) {
  const [title, rename] = useState(initial?.title ?? "");
  const [summary, describe] = useState(initial?.summary ?? "");
  const [url, link] = useState(initial?.url ?? "");
  const { gaps, field, error } = useGaps(initial);
  const valid = validProjectLink(url);
  async function save() {
    const fields = { title: title.trim(), summary: summary.trim(), url: url.trim(), gaps };
    if (await act("submit", fields, initial ? "作品已更新" : "作品已提交，可以在下方添加附件"))
      close();
  }
  return (
    <form
      className="ac-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <TitleFields title={title} setTitle={rename} summary={summary} setSummary={describe} />
      <GapInput {...field} hint="例如，希望找到两位试走者" />
      <ProjectLink url={url} link={link} valid={valid} />
      <p className="ac-muted">提交后可加附件。本场成员能看到作品和附件，请勿填写联系方式。</p>
      <Controls
        busy={busy}
        disabled={!title.trim() || !!error || !valid}
        close={close}
        label={initial ? "保存修改" : "提交作品"}
      />
    </form>
  );
}

export function ApplyForm({
  initial: team,
  act,
  busy,
  close,
}: FormProps<TeamView> & { initial: TeamView }) {
  const [note, write] = useState("");
  async function send() {
    if (
      await act(
        "apply",
        { team_id: team.id, note: note.trim() },
        "申请已发给队长，可在这里查看进度",
      )
    )
      close();
  }
  return (
    <form
      className="ac-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label className="ac-field">
        给{team.name}的留言（选填）
        <textarea
          placeholder="说说你能帮上什么忙"
          value={note}
          rows={2}
          maxLength={100}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <p className="ac-muted">队长和主办方可见，请勿填写联系方式。</p>
      <Controls busy={busy} disabled={false} close={close} label="发送申请" />
    </form>
  );
}

type TitleProps = {
  title: string;
  setTitle: (s: string) => void;
  summary: string;
  setSummary: (s: string) => void;
  team?: boolean;
};
function TitleFields({ title, setTitle, summary, setSummary, team }: TitleProps) {
  return (
    <>
      <label className="ac-field">
        {team ? "队名" : "作品名称"}
        <input
          required
          maxLength={team ? 30 : 40}
          value={title}
          placeholder={team ? "例如，折线队" : "例如，折线地图"}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="ac-field">
        {team ? "招募说明" : "作品简介"}
        <textarea
          rows={team ? 3 : 4}
          maxLength={team ? 200 : 500}
          placeholder={team ? "介绍想做的事和期待的队友" : "让大家了解作品和体验方法"}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>
    </>
  );
}

function ProjectLink({
  url,
  link,
  valid,
}: {
  url: string;
  link: (s: string) => void;
  valid: boolean;
}) {
  return (
    <label className="ac-field">
      演示链接（选填）
      <input
        type="url"
        placeholder="https://"
        value={url}
        maxLength={300}
        onChange={(e) => link(e.target.value)}
        aria-invalid={!valid}
      />
      {!valid && (
        <span role="alert" className="ac-error">
          请填写不含登录信息的 http 或 https 链接。
        </span>
      )}
    </label>
  );
}
