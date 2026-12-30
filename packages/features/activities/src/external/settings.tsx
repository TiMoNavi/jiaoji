"use client";

import { useState } from "react";
import { blockDefinition, windowDigest, type WindowPermission } from "@jiaoji/schema";
import type { SettingsPage } from "../module-pages";
import { patchActivity } from "../manage/network";
import { approved, labels, permissionsOf, type WindowActivity } from "./view";

type Props = SettingsPage<WindowActivity>;

export function approvalChanges(
  activity: WindowActivity,
  selected: WindowPermission[],
  notify: boolean,
) {
  const permissions = permissionsOf(activity);
  const config = { ...activity.config };
  if (!selected.length) {
    delete config.window_approval;
    delete config.notify;
    return { config, open: false };
  }
  const digest = windowDigest(activity.kind);
  if (
    !digest ||
    permissions.length !== selected.length ||
    !permissions.every((p) => selected.includes(p))
  )
    return;
  config.window_approval = { version: blockDefinition(activity.kind).version, digest };
  if (permissions.includes("notify.request")) config.notify = notify;
  return { config };
}

function useApproval({ activity, busy, eventId, run }: Props) {
  const permissions = permissionsOf(activity);
  const current = approved(activity, activity.config.window_approval);
  const [selected, setSelected] = useState<WindowPermission[]>(current ? [...permissions] : []);
  const [notify, setNotify] = useState(current && activity.config.notify === true);
  const canSave =
    !busy &&
    !!selected.length &&
    selected.length === permissions.length &&
    (!current || notify !== !!activity.config.notify);
  const change = (key: WindowPermission, checked: boolean) =>
    setSelected((items) => (checked ? [...items, key] : items.filter((p) => p !== key)));
  const save = (revoke: boolean) => {
    if (busy || (!revoke && !canSave)) return;
    const changes = approvalChanges(activity, revoke ? [] : selected, notify);
    if (changes) void run(() => patchActivity(eventId, activity, changes));
  };
  return { permissions, selected, current, change, notify, setNotify, canSave, save };
}

function ApprovalPanel(props: Props) {
  const editor = useApproval(props);
  const { permissions, selected, current, change, notify, setNotify } = editor;
  const replacing = !!props.activity.config.window_approval && !current;
  return (
    <section className="ec-stack">
      <h4>外部窗口 · 第 {blockDefinition(props.activity.kind).version} 版</h4>
      <p>逐项核对下列权限。个人资料仍由每位参加者自己决定是否提供。</p>
      {replacing && (
        <p role="alert">窗口版本或说明有变动。若已有提交，请添加新板块，避免转交旧记录。</p>
      )}
      {props.activity.data.unavailable && (
        <p role="status">开放前，请核对平台是否启用本版并保存下列授权。</p>
      )}
      {permissions.map((key) => (
        <label className="window-choice" key={key}>
          <input
            type="checkbox"
            checked={selected.includes(key)}
            disabled={current}
            onChange={(event) => change(key, event.currentTarget.checked)}
          />
          {labels[key]}
        </label>
      ))}
      {permissions.includes("notify.request") && (
        <label className="window-choice">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.currentTarget.checked)}
          />
          下次立即开放时，确认后发送站内提醒。每人每场每 10 分钟至多一次。
        </label>
      )}
      <ApprovalButtons {...editor} replacing={replacing} />
    </section>
  );
}

function ApprovalButtons({
  current,
  permissions,
  canSave,
  save,
  replacing,
}: ReturnType<typeof useApproval> & { replacing: boolean }) {
  return (
    <div className="act-add">
      {(!current || permissions.includes("notify.request")) && (
        <button
          type="button"
          className="ev-primary"
          disabled={!canSave}
          onClick={() => save(false)}
        >
          {current ? "保存提醒设置" : "同意并保存本版权限"}
        </button>
      )}
      {(current || replacing) && (
        <button type="button" className="ev-ghost" onClick={() => save(true)}>
          撤销授权并关闭
        </button>
      )}
    </div>
  );
}

export function Settings(props: Props) {
  return <ApprovalPanel {...props} key={[props.activity.id, props.activity.version].join("/")} />;
}
