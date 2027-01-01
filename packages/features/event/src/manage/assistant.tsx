import { CloudState } from "@jiaoji/web-kit/sky";
import { SaveAssistant, type AssistantConfig, type EventAssistants } from "@jiaoji/schema";
import { useState, type FormEvent } from "react";
import { useReload } from "./live";
import { useCommand, useResource } from "./resources";
import "./assistant.css";

type Capability = EventAssistants["capabilities"][number];
type EditorProps = {
  path: string;
  config: AssistantConfig;
  options: Capability[];
  read: () => void;
};

export function choices(config: AssistantConfig, abilities: Capability[]) {
  return abilities.filter((item) => item.audience === config.audience);
}

function useAssistant({ config, path, read }: EditorProps) {
  const [draft, update] = useState<AssistantConfig>();
  const [committed, remember] = useState<AssistantConfig>();
  const current = committed && committed.version > config.version ? committed : config;
  const form = draft ?? current;
  const stale = form.version !== current.version;
  const [invalid, reject] = useState("");
  const command = useCommand();
  function change(patch: Partial<SaveAssistant>) {
    reject("");
    command.clear();
    update((prev) => ({ ...(prev ?? current), ...patch }));
  }
  function toggle(key: string, enabled: boolean) {
    const selected = new Set(form.capabilities);
    if (enabled) selected.add(key);
    else selected.delete(key);
    change({ capabilities: Array.from(selected) });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (stale) return;
    const input = SaveAssistant.safeParse(form);
    if (!input.success) return reject("请填写助手名称，名称最多 20 字，说明最多 500 字。");
    void command.run<AssistantConfig>(
      path + "/" + config.preset,
      "PUT",
      input.data,
      (saved) => {
        remember(saved);
        update(undefined);
        read();
      },
      "已保存，正在核对本场权限。",
    );
  }
  const discard = () => update(undefined);
  return { form, change, toggle, submit, invalid, stale, discard, ...command };
}

function unavailableReason(item: Capability, items: Capability[], selected: string[]) {
  if (!item.available) return "关联板块未开或暂不可用，助手读不到。";
  if (!item.requiresAny) return;
  const choices = items.filter(
    (other) => other.available && item.requiresAny?.includes(other.name),
  );
  if (choices.some((other) => selected.includes(other.name))) return;
  if (!choices.length) return "相关板块尚未开放，助手读不到。";
  const titles = choices.map((other) => other.label);
  return titles.length === 1 ? `先开启“${titles[0]}”。` : `先开启${titles.join("、")}中的一项。`;
}

function Permission({
  item,
  items,
  editor,
}: {
  item: Capability;
  items: Capability[];
  editor: ReturnType<typeof useAssistant>;
}) {
  const selected = editor.form.capabilities;
  const reason = unavailableReason(item, items, selected);
  const disabled = !editor.form.enabled || !!reason;
  return (
    <label className="org-permission">
      <span>
        <b>{item.label}</b>
        <small>{item.description}</small>
        {reason && <small>{reason}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={item.label}
        checked={!disabled && selected.includes(item.name)}
        disabled={disabled}
        onChange={(e) => editor.toggle(item.name, e.target.checked)}
      />
    </label>
  );
}

function Options({
  items,
  editor,
}: {
  items: Capability[];
  editor: ReturnType<typeof useAssistant>;
}) {
  return (
    <>
      {(["read", "draft"] as const).map((effect) => {
        const group = items.filter((item) => item.effect === effect);
        if (!group.length) return null;
        return (
          <fieldset className="org-capabilities" key={effect}>
            <legend>{effect === "read" ? "可读取的内容" : "活动助手能帮什么忙"}</legend>
            {group.map((item) => (
              <Permission key={item.name} item={item} items={items} editor={editor} />
            ))}
            {effect === "read" && (
              <small className="org-permission-hint">
                联系方式、别人的画像草稿和只给主办方看的报名答案，助手都读不到。
              </small>
            )}
          </fieldset>
        );
      })}
      {!items.length && <p>当前没有适用的能力。</p>}
    </>
  );
}

function AssistantFields({ editor }: { editor: ReturnType<typeof useAssistant> }) {
  const { form, change } = editor;
  return (
    <>
      <label className="org-check">
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={(e) => change({ enabled: e.target.checked })}
        />
        开启{form.audience === "member" ? "参加者" : "主办方"}对话助手
      </label>
      <small>关闭后，本场新旧对话都会停用。助手不能代发好友申请，也不能替人同意。</small>
      <label>
        助手名称
        <input
          required
          maxLength={20}
          value={form.name}
          onChange={(e) => change({ name: e.target.value })}
        />
      </label>
      <label>
        本场补充说明
        <textarea
          rows={3}
          maxLength={500}
          value={form.instructions}
          placeholder="如语气、会场安排。不要写联系方式或名单。"
          onChange={(e) => change({ instructions: e.target.value })}
        />
      </label>
    </>
  );
}

function AssistantEditor(props: EditorProps) {
  const editor = useAssistant(props);
  const { submit, busy, invalid, issue, notice } = editor;
  return (
    <form onSubmit={submit} className="org-inputs org-stack" inert={busy} aria-busy={busy}>
      <Options items={choices(props.config, props.options)} editor={editor} />
      <AssistantFields editor={editor} />
      {(issue || invalid) && (
        <p className="ev-error" role="alert">
          {issue || invalid}
        </p>
      )}
      {notice && (
        <p className="ap-ok" role="status">
          {notice}
        </p>
      )}
      {editor.stale && (
        <div role="alert" className="org-problems">
          助手设置已在别处修改。这里保留了你的输入，请先核对。
          <button type="button" className="ap-link" onClick={editor.discard}>
            放弃草稿并查看最新设置
          </button>
        </div>
      )}
      <button className="ev-ghost" type="submit" disabled={busy || editor.stale}>
        {busy ? "保存中…" : "保存助手设置"}
      </button>
    </form>
  );
}

function AssistantStatus({ error, message }: { error?: string; message: string }) {
  if (error)
    return (
      <CloudState compact role="alert">
        {error}
      </CloudState>
    );
  return message ? (
    <p className="ap-ok" role="status">
      {message}
    </p>
  ) : null;
}

export function AssistantPanel({ eventId, revision = 0 }: { eventId: string; revision?: number }) {
  const path = "/assistants/events/" + eventId;
  const { data: loaded, loading, load, error, refresh } = useResource<EventAssistants>(path);
  useReload(revision, refresh);
  const data = loaded?.event_id === eventId ? loaded : undefined;
  const [message, setMessage] = useState("");
  function reread(saved = false) {
    setMessage(saved ? "已保存助手设置。" : "");
    void load();
  }
  return (
    <section id="event-assistant" className="ap-card org-stack">
      <div className="org-heading">
        <h2>活动助手能读什么</h2>
        <button type="button" className="ap-link" disabled={loading} onClick={() => reread()}>
          {loading ? "读取中…" : error ? "重试" : "刷新设置"}
        </button>
      </div>
      <AssistantStatus error={error} message={loading ? "" : message} />
      {data && !data.assistants.length && <CloudState>这场活动没有可配置的助手。</CloudState>}
      {data?.assistants.map((config) => (
        <AssistantEditor
          key={eventId + config.preset}
          path={path}
          config={config}
          options={data.capabilities}
          read={() => reread(true)}
        />
      ))}
    </section>
  );
}
