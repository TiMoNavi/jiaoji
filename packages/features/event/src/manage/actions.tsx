import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import type { OwnedEvent } from "@jiaoji/schema";
import { useRef, useState } from "react";
import { useCommand } from "./resources";
import type { EventEditorProps } from "./settings";
import type { Stage } from "./overview-model";

type Action = "duplicate" | "end" | "delete";

const actions = {
  duplicate: {
    name: "复制成新活动",
    button: "复制活动",
    hint: "保留活动类型、名额、报名方式和可复用的板块及问卷配置。请重新填写时间、地点和介绍。名单、报名答案、作品、结果与邀请码不带过去。",
  },
  end: {
    name: "提前结束活动",
    button: "结束活动",
    hint: "本场将立即进入回顾，不再接受报名或新的好友申请。原有记录保留，可用的补录和评分仍按各板块规则办理。",
  },
  delete: { name: "删除这份草稿", button: "删除草稿", hint: "只会删除当前草稿，无法恢复。" },
};

/** 复制中途失败时，用原操作编号继续。存储不可用时，仍能在当前页面重试。 */
export function copyRequestId(
  eventId: string,
  generate: () => string,
  storage?: Pick<Storage, "getItem" | "setItem">,
) {
  const key = "jiaoji-copy:" + eventId;
  try {
    const existing = storage?.getItem(key);
    if (existing) return existing;
  } catch {
    /* 浏览器禁用会话存储时使用页内编号。 */
  }
  const id = generate();
  try {
    storage?.setItem(key, id);
  } catch {
    /* 页内编号仍可用于重试。 */
  }
  return id;
}

function session() {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function useOwnerActions({ event, onChange }: EventEditorProps) {
  const [confirming, confirm] = useState<Action | null>(null);
  const request = useRef("");
  const { busy, issue, run, clear } = useCommand();
  const path = "/events/" + event.id;
  function execute(action: Action) {
    if (action === "duplicate") {
      request.current ||= copyRequestId(event.id, newRequestId, session());
      return run<OwnedEvent>(
        path + "/duplicate?request_id=" + encodeURIComponent(request.current),
        "POST",
        undefined,
        (copy) => {
          try {
            session()?.removeItem("jiaoji-copy:" + event.id);
          } catch {
            /* 复制已经完成。 */
          }
          window.location.assign("/organizer/" + copy.id);
        },
      );
    }
    if (action === "delete")
      return run(path, "DELETE", undefined, () => window.location.assign("/events"));
    return run<OwnedEvent>(path + "/end", "POST", undefined, (saved) => {
      confirm(null);
      onChange(saved);
    });
  }
  return { confirming, confirm, busy, issue, execute, clear };
}

type ActionProps = { action: Action; state: ReturnType<typeof useOwnerActions> };

function ConfirmAction({ action, state }: ActionProps) {
  const { busy, issue, execute, clear, confirm } = state;
  const text = issue && action === "duplicate" ? "继续上次复制" : "确认" + actions[action].button;
  function cancel() {
    clear();
    confirm(null);
  }
  return (
    <div>
      <div className="org-row">
        <button
          type="button"
          disabled={busy}
          className={"ap-pill" + (action === "duplicate" ? "" : " ap-pill-danger")}
          onClick={() => void execute(action)}
        >
          {busy ? "正在处理…" : text}
        </button>
        <button type="button" disabled={busy} className="ap-pill" onClick={cancel}>
          取消
        </button>
      </div>
      {issue && (
        <p role="alert" className="ev-error">
          {issue}
        </p>
      )}
    </div>
  );
}

function ActionRow({ action, state }: ActionProps) {
  const { button, name, hint } = actions[action];
  function ask() {
    state.clear();
    state.confirm(action);
  }
  return (
    <li>
      <div>
        <b>{name}</b>
        <small>{hint}</small>
      </div>
      {state.confirming === action ? (
        <ConfirmAction action={action} state={state} />
      ) : (
        <button type="button" className="ap-pill" disabled={state.busy} onClick={ask}>
          {button}
        </button>
      )}
    </li>
  );
}

export function MoreActions(props: EventEditorProps & { stage: Stage }) {
  const state = useOwnerActions(props);
  if (!props.event.is_owner) return null;
  return (
    <section id="event-actions" className="ap-card ap-more">
      <h2>创建者操作</h2>
      <ul>
        <ActionRow action="duplicate" state={state} />
        {props.stage === "进行中" && <ActionRow action="end" state={state} />}
        {props.stage === "草稿" && <ActionRow action="delete" state={state} />}
      </ul>
    </section>
  );
}
