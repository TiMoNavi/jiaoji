import { SaveAssistant, type AssistantConfig, type EventAssistants } from "@jiaoji/schema";
import { useState, type FormEvent } from "react";
import { useCommand, useResource } from "./resources";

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
  const [form, update] = useState(config);
  const [invalid, reject] = useState("");
  const command = useCommand();
  function change(patch: Partial<SaveAssistant>) {
    reject("");
    command.clear();
    update((prev) => ({ ...prev, ...patch }));
  }
  function toggle(key: string, enabled: boolean) {
    const selected = new Set(form.capabilities);
    if (enabled) selected.add(key);
    else selected.delete(key);
    change({ capabilities: Array.from(selected) });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const input = SaveAssistant.safeParse(form);
    if (!input.success) return reject("请填写助手名称，名称最多 20 字，说明最多 500 字。");
    void command.run<AssistantConfig>(
      path + "/" + config.preset,
      "PUT",
      input.data,
      (saved) => {
        update({ ...saved });
        read();
      },
      "已保存，正在核对本场权限。",
    );
  }
  return { form, change, toggle, submit, invalid, ...command };
}

function Options({
  items,
  editor,
}: {
  items: Capability[];
  editor: ReturnType<typeof useAssistant>;
}) {
  return (
    <fieldset className="org-capabilities">
      <legend>允许助手做什么</legend>
      {items.map((item) => (
        <label key={item.name} className="org-check">
          <input
            type="checkbox"
            checked={editor.form.capabilities.includes(item.name)}
            disabled={!item.available}
            onChange={(e) => editor.toggle(item.name, e.target.checked)}
          />
          <span>
            <b>{item.label}</b> · {item.effect === "read" ? "查看" : "起草"}
            <small>{item.description}</small>
            {!item.available && <small>关联板块未开或暂不可用，更新现场设置后再刷新。</small>}
          </span>
        </label>
      ))}
      {!items.length && <p>当前没有适用的能力。</p>}
    </fieldset>
  );
}

function AssistantFields({ editor }: { editor: ReturnType<typeof useAssistant> }) {
  const { form, change } = editor;
  return (
    <>
      {" "}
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
      <AssistantFields editor={editor} />
      <Options items={choices(props.config, props.options)} editor={editor} />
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
      <button className="ev-ghost" type="submit" disabled={busy}>
        {busy ? "保存中…" : "保存助手设置"}
      </button>
    </form>
  );
}

export function AssistantPanel({ eventId }: { eventId: string }) {
  const path = "/assistants/events/" + eventId;
  const { data, loading, load, error } = useResource<EventAssistants>(path);
  const [message, setMessage] = useState("");
  function reread(saved = false) {
    setMessage(saved ? "已保存助手设置。" : "");
    void load();
  }
  return (
    <section id="event-assistant" className="ap-card org-stack">
      <div className="org-heading">
        <h2>活动助手</h2>
        <button type="button" className="ap-link" disabled={loading} onClick={() => reread()}>
          {loading ? "读取中…" : error ? "重试" : "刷新设置"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!error && !loading && message && (
        <p className="ap-ok" role="status">
          {message}
        </p>
      )}
      {data && !data.assistants.length && <p>这场活动没有可配置的助手。</p>}
      {data?.assistants.map((config) => (
        <AssistantEditor
          key={config.preset + config.version}
          path={path}
          config={config}
          options={data.capabilities}
          read={() => reread(true)}
        />
      ))}
    </section>
  );
}
