"use client";

import { blockDefinition, type FieldAnswers } from "@jiaoji/schema";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import { useCommand, useWrite } from "../manage/commands";
import { Confirm } from "../activity-controls";
import { EntryForm, Answers } from "../records/answers";
import { permissionsOf } from "./view";
import { usableWindow, type Opened, type WindowProps } from "./access";

type Props = WindowProps & { opened: Opened; failed: () => void };

export function writeScope({ item, userId }: Opened) {
  return { version: item.version, expected_user_id: userId, commit_scope: item.data.commit_scope };
}

function useActions({ eventId, opened, onChange, failed, ended }: Props) {
  const { userId, item } = opened;
  const write = useWrite(onChange);
  const send = useCommand(eventId, item.id, write.run);
  async function confirm(
    action: "submit" | "withdraw",
    change: { values: FieldAnswers } | { id: string },
  ) {
    if (
      !matchesPageAccount(userId) ||
      document.hidden ||
      !usableWindow(item, ended) ||
      !permissionsOf(item).includes("records.write")
    ) {
      failed();
      return false;
    }
    const saved = await send(action, { ...writeScope(opened), ...change });
    if (!saved) failed();
    return saved;
  }
  return {
    busy: write.busy,
    error: write.failure,
    submit: (values: FieldAnswers) => confirm("submit", { values }),
    withdraw: (id: string) => confirm("withdraw", { id }),
  };
}

export function TrustedControls(props: Props) {
  const { item } = props.opened;
  const { data } = item;
  const actions = useActions(props);
  const rule = blockDefinition(item.kind).collection;
  const fields = data.content?.questions ?? [];
  const read = permissionsOf(item).includes("records.read");
  if (!rule || !permissionsOf(item).includes("records.write")) return null;
  return (
    <section className="ac-stack" aria-label="交集确认区">
      <h3>我的提交</h3>
      <p className="window-caption">
        {rule.visibility === "members"
          ? "本场成员可查看你的提交。"
          : "请不要填写联系方式或其他私密信息。"}
      </p>
      {data.can_submit && <EntryForm activity={item} busy={actions.busy} submit={actions.submit} />}
      {actions.error && <p role="alert">{actions.error}</p>}
      {data.mine
        .filter((r) => r.mine)
        .map((row) => (
          <div key={row.id} className="ac-card">
            <strong>已提交</strong>
            {read && <Answers fields={fields} values={row.values} />}
            {data.can_withdraw && (
              <Confirm
                label={rule.withdrawLabel ?? "撤回"}
                question="确认撤回这份记录吗？"
                disabled={actions.busy}
                onConfirm={() => void actions.withdraw(row.id)}
              />
            )}
          </div>
        ))}
      {!data.can_submit && !data.mine.length && <p>现在无法提交，请稍后再试。</p>}
    </section>
  );
}
