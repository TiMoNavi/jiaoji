import { CloudState } from "@jiaoji/web-kit/sky";
import { useState } from "react";
import { Check, ChevronLeft, LockKeyhole, Pencil, Plus, Users, X } from "lucide-react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { EventNeed, NeedVisibility, OwnNeeds, ResourceKind } from "@jiaoji/schema";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { categories, initialNeed, saveNeed, stopNeed, type NeedDraft } from "./needs";

interface Props {
  event: string;
  needs: OwnNeeds;
  dismiss: () => void;
  refresh: () => void;
  saved: (item: EventNeed) => void;
}
type Manager = ReturnType<typeof useManager>;
type Task = { type: "edit"; draft: NeedDraft } | { type: "stop"; item: EventNeed };
const scopes = { members: "本场成员可见", recommendation_only: "只用于推荐" };
const status = { expired: "已过期", stopped: "已停止", active: "生效中" };

function useManager(props: Props) {
  const [task, setTask] = useState<Task>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  function change(next?: Task) {
    setFailure(undefined);
    setTask(next);
  }
  async function submit() {
    if (!task || busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const result =
        task.type === "stop"
          ? await stopNeed(props.event, task.item)
          : await saveNeed(props.event, task.draft);
      props.saved(result);
    } catch (error) {
      setFailure(error);
      setBusy(false);
    }
  }
  function edit(item?: EventNeed) {
    change({ type: "edit", draft: initialNeed(props.needs.default_visibility, item) });
  }
  return { task, busy, submit, edit, change, failure, ...props };
}

function NeedItem({ editor, item }: { editor: Manager; item: EventNeed }) {
  const { needs, edit, change } = editor;
  const active = item.status === "active" && needs.writable;
  return (
    <li>
      <strong>{item.text}</strong>
      <small>
        {active ? scopes[item.visibility] : status[item.status]}
        {item.category && " · " + categories[item.category]}
        {active &&
          item.expires_at &&
          " · 截止 " + new Date(item.expires_at).toLocaleString("zh-CN")}
      </small>
      {active && (
        <div className="jd-actions">
          <button className="jd-light" onClick={() => edit(item)}>
            <Pencil size={15} />
            编辑
          </button>
          <button className="jd-link" onClick={() => change({ type: "stop", item })}>
            停止这条
          </button>
        </div>
      )}
    </li>
  );
}

function NeedList({ editor }: { editor: Manager }) {
  const { needs, edit } = editor;
  return (
    <>
      <p>需要只保存在这场活动。活动结束后自动失效，也可以提前停止。</p>
      {needs.writable && (
        <button className="jd-primary" onClick={() => edit()}>
          <Plus size={18} />
          写一条需要
        </button>
      )}
      {!needs.items.length && (
        <CloudState compact pose="write">
          还没有写过本场需要。
        </CloudState>
      )}
      <ul className="jd-needs">
        {needs.items.map((item) => (
          <NeedItem key={item.id} item={item} editor={editor} />
        ))}
      </ul>
    </>
  );
}

type Edit = { draft: NeedDraft; update: (change: Partial<NeedDraft>) => void };
function Visibility({ draft, update }: Edit) {
  function option(scope: NeedVisibility) {
    const yes = draft.visibility === scope;
    return (
      <button type="button" aria-pressed={yes} onClick={() => update({ visibility: scope })}>
        {scope === "members" ? <Users size={16} /> : <LockKeyhole size={16} />}
        {scopes[scope]}
      </button>
    );
  }
  return (
    <fieldset>
      <legend>谁能看到这条需要？</legend>
      <div className="jd-choice">
        {option("members")}
        {option("recommendation_only")}
      </div>
      <small>
        {draft.visibility === "members"
          ? "同场成员能在卡片和完整画像里看到，推荐理由也可引用。"
          : "只用于推荐排序，不展示给其他人。"}
      </small>
    </fieldset>
  );
}
function localTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function Details({ draft, update }: Edit) {
  return (
    <div className="jd-fields">
      <label>
        类别
        <select
          value={draft.category ?? ""}
          onChange={(e) => update({ category: (e.target.value || null) as ResourceKind | null })}
        >
          <option value="">不限</option>
          {Object.entries(categories).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        提前停止（选填，按设备时间）
        <input
          type="datetime-local"
          value={localTime(draft.expires_at)}
          onChange={(e) => {
            const date = new Date(e.target.value);
            update({ expires_at: Number.isFinite(+date) ? date.toISOString() : null });
          }}
        />
      </label>
    </div>
  );
}

function Editor({ editor, draft }: { editor: Manager; draft: NeedDraft }) {
  function update(patch: Partial<NeedDraft>) {
    editor.change({ type: "edit", draft: { ...draft, ...patch } });
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void editor.submit();
      }}
    >
      <fieldset className="jd-stack" disabled={editor.busy}>
        <label>
          这次活动里，你希望得到什么帮助？
          <textarea
            required
            maxLength={300}
            rows={4}
            autoComplete="off"
            value={draft.text}
            onChange={(e) => update({ text: e.target.value })}
            placeholder="例如，想找人拍下纸桥受力的瞬间"
          />
        </label>
        <small>请勿填写联系方式。公开主页、长图和分享预览都不显示本场需要。</small>
        <Visibility draft={draft} update={update} />
        <Details draft={draft} update={update} />
        <button type="submit" disabled={!draft.text.trim()} className="jd-primary">
          <Check size={18} />
          {editor.busy ? "正在保存…" : "保存到本场"}
        </button>
      </fieldset>
    </form>
  );
}

function Current({ editor }: { editor: Manager }) {
  const { task, busy, submit } = editor;
  if (!task) return <NeedList editor={editor} />;
  if (task.type === "edit") return <Editor editor={editor} draft={task.draft} />;
  return (
    <>
      <strong>{task.item.text}</strong>
      <p>停止后，成员将看不到这条需要，它也不再参与推荐。之后可以再写一条。</p>
      <button className="jd-primary" disabled={busy} onClick={submit}>
        {busy ? "正在停止…" : "确认停止"}
      </button>
    </>
  );
}

export function NeedManager(props: Props) {
  const editor = useManager(props);
  const { task, busy, failure } = editor;
  const title =
    task?.type === "stop" ? "停止这条需要" : task?.type === "edit" ? "填写本场需要" : "我需要";
  const dismiss = () => {
    if (!busy) props.dismiss();
  };
  return (
    <PaperDialog className="jd-dialog" label={title} onClose={dismiss}>
      <div className="jd-stack">
        <header>
          {task && (
            <button aria-label="返回需要列表" disabled={busy} onClick={() => editor.change()}>
              <ChevronLeft />
            </button>
          )}
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={dismiss} disabled={busy}>
            <X />
          </button>
        </header>
        <Current editor={editor} />
        {failure !== undefined && (
          <p role="alert">
            {errorText(failure)}
            {failure instanceof ApiFailure && failure.code === "conflict" && (
              <button className="jd-link" onClick={props.refresh}>
                重新读取
              </button>
            )}
          </p>
        )}
      </div>
    </PaperDialog>
  );
}
