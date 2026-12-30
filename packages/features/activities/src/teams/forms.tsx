import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorText } from "@jiaoji/api-client";
import { CreationPanel, draftOwner, type DraftValues } from "@jiaoji/web-kit/creation-draft";
import type { TeamView, EntryView } from "@jiaoji/schema";
import { GapInput } from "../activity-controls";
import { parseGaps } from "../activity-state";
import { validProjectLink } from "./project-details";
import type { Action } from "./actions";

type FormProps<T> = { initial?: T; busy: boolean; act: Action; close: () => void };
type Editor<T> = FormProps<T> & { eventId: string; activityId: string };
type ProjectProps = Editor<EntryView> & { teamId: string | null; userId: string };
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

function useSubmission(act: Action, owner?: string) {
  const pending = useRef<AbortController | null>(null);
  const [checking, wait] = useState(false);
  const [failure, report] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  async function send(action: string, input: object, notice: string) {
    if (pending.current) return false;
    const controller = new AbortController();
    pending.current = controller;
    wait(true);
    report("");
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
      if (owner) await draftOwner(signal, owner);
      return await act(action, { ...input, expected_user_id: owner }, notice);
    } catch (error) {
      if (!controller.signal.aborted) report(errorText(error));
      return false;
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }
  return { send, checking, failure };
}

function useMemberDraft(act: Action, initial: DraftValues, userId?: string) {
  const [values, set] = useState(initial);
  const [owner, bind] = useState<string | undefined>(userId);
  const update = (next: DraftValues) => set((before) => ({ ...before, ...next }));
  const apply = (next: DraftValues, _withTemplate: boolean, account: string) => {
    bind(account);
    update(next);
  };
  const field = (key: string) => ({
    value: values[key] ?? "",
    onChange: (text: string) => update({ [key]: text }),
  });
  const gaps = field("gaps");
  const submission = useSubmission(act, owner);
  return {
    field,
    panel: { apply, current: values, expectedOwner: owner },
    gaps,
    ...parseGapsResult(gaps.value),
    ...submission,
  };
}

function parseGapsResult(text: string) {
  const { gaps, error } = parseGaps(text);
  return { items: gaps, error };
}

type Field = ReturnType<ReturnType<typeof useMemberDraft>["field"]>;

function Extra({ label, field, max }: { label: string; field: Field; max: number }) {
  return (
    <label className="ac-field">
      {label}
      <textarea
        rows={2}
        maxLength={max}
        value={field.value}
        onChange={(e) => field.onChange(e.target.value)}
      />
    </label>
  );
}

function useRecruitment({ initial, act, close }: Editor<TeamView>) {
  const draft = useMemberDraft(act, {
    name: initial?.name ?? "",
    recruiting: initial?.recruiting ?? "",
    idea: initial?.idea ?? "",
    progress: initial?.progress ?? "",
    gaps: initial?.gaps.join("、") ?? "",
  });
  const name = draft.field("name");
  const recruiting = draft.field("recruiting");
  const idea = draft.field("idea");
  const progress = draft.field("progress");
  const disabled = !name.value.trim() || !!draft.error;
  async function save() {
    if (disabled) return;
    const input = {
      name: name.value.trim(),
      recruiting: recruiting.value.trim(),
      idea: idea.value.trim(),
      progress: progress.value.trim(),
      gaps: draft.items,
      team_id: initial?.id,
    };
    if (
      await draft.send(
        initial ? "update" : "create",
        input,
        initial ? "招募信息已保存" : "已建队，队伍出现在本场组队列表里",
      )
    )
      close();
  }
  return { ...draft, name, recruiting, idea, progress, save, disabled };
}

function confirmChanges(save: () => Promise<void>) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save();
  };
}
export function TeamForm(props: Editor<TeamView>) {
  const { initial, busy, close, eventId, activityId } = props;
  const draft = useRecruitment(props);
  return (
    <form className="ac-form" onSubmit={confirmChanges(draft.save)}>
      <h3>{initial ? "编辑招募信息" : "建立队伍"}</h3>
      {!initial && (
        <CreationPanel
          host="team"
          scope={{ eventId, activityId }}
          busy={busy || draft.checking}
          placeholder="想做什么，进展如何，还需要谁一起做？"
          {...draft.panel}
        />
      )}
      <TitleFields
        title={draft.name.value}
        setTitle={draft.name.onChange}
        summary={draft.recruiting.value}
        setSummary={draft.recruiting.onChange}
        team
      />
      <Extra label="想做什么" field={draft.idea} max={200} />
      <Extra label="做到哪了" field={draft.progress} max={200} />
      <GapInput {...draft.gaps} hint="例如，室内导览设计、路线试走" />
      <p className="ac-muted">本场成员能看到招募信息，请勿填写联系方式。</p>
      {draft.failure && (
        <p role="alert" className="ac-error">
          {draft.failure}
        </p>
      )}
      <Controls
        busy={busy || draft.checking}
        disabled={draft.disabled}
        close={close}
        label={initial ? "保存招募" : "确认建队"}
      />
    </form>
  );
}

function useProject({ initial, act, close, teamId, userId }: ProjectProps) {
  const draft = useMemberDraft(
    act,
    {
      title: initial?.title ?? "",
      summary: initial?.summary ?? "",
      tagline: initial?.tagline ?? "",
      progress: initial?.progress ?? "",
      gaps: initial?.gaps.join("、") ?? "",
    },
    userId,
  );
  const [url, link] = useState(initial?.url ?? "");
  const title = draft.field("title");
  const summary = draft.field("summary");
  const tagline = draft.field("tagline");
  const progress = draft.field("progress");
  const valid = validProjectLink(url);
  const disabled = !title.value.trim() || !!draft.error || !valid;
  async function save() {
    if (disabled) return;
    const fields = {
      title: title.value.trim(),
      summary: summary.value.trim(),
      url: url.trim(),
      expected_team_id: teamId,
      expected_entry_id: initial?.id ?? null,
      expected_updated_at: initial?.updated_at,
      tagline: tagline.value.trim(),
      progress: progress.value.trim(),
      gaps: draft.items,
    };
    if (
      await draft.send("submit", fields, initial ? "作品已更新" : "作品已提交，可以在下方添加附件")
    )
      close();
  }
  return { ...draft, title, summary, tagline, progress, save, disabled, url, link, valid };
}

export function EntryForm(props: ProjectProps) {
  const { initial, busy, close, eventId, activityId } = props;
  const draft = useProject(props);
  return (
    <form className="ac-form" onSubmit={confirmChanges(draft.save)}>
      <CreationPanel
        host="project"
        scope={{ eventId, activityId }}
        busy={busy || draft.checking}
        placeholder="介绍做出的东西、试过的方法和结果。"
        {...draft.panel}
      />
      <TitleFields
        title={draft.title.value}
        setTitle={draft.title.onChange}
        summary={draft.summary.value}
        setSummary={draft.summary.onChange}
      />
      <Extra label="一句话介绍" field={draft.tagline} max={80} />
      <Extra label="进展和效果" field={draft.progress} max={200} />
      <GapInput {...draft.gaps} hint="例如，希望找到两位试走者" />
      <ProjectLink url={draft.url} link={draft.link} valid={draft.valid} />
      <p className="ac-muted">提交后可加附件。本场成员能看到作品和附件，请勿填写联系方式。</p>
      {draft.failure && (
        <p role="alert" className="ac-error">
          {draft.failure}
        </p>
      )}
      <Controls
        busy={busy || draft.checking}
        disabled={draft.disabled}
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
