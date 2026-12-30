import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import type { OwnedEvent } from "@jiaoji/schema";
import { useRef, useState } from "react";
import { useCommand } from "./resources";
import type { Workspace } from "../manage";
import { Item, Sheet } from "./ui";
import type { Stage } from "./overview-model";

type Action = "duplicate" | "end" | "delete" | "cancel";

const actions = {
  duplicate: {
    name: "复制成新活动",
    button: "复制活动",
    hint: "保留活动类型、名额、谁能来和可复用的板块及问卷配置。请重新填写时间、地点和介绍。名单、报名答案、作品、结果与邀请码不带过去。",
  },
  end: {
    name: "提前结束活动",
    button: "结束活动",
    hint: "本场将立即进入回顾，不再接受报名或新的好友申请。原有记录保留，可用的补录和评分仍按各板块规则办理。",
  },
  cancel: {
    name: "确认取消活动？",
    button: "取消活动",
    hint: "取消后无法恢复。报名、签到、找人和新的好友申请都会停止，名单和记录会保留。",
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

export function availableActions(event: OwnedEvent, stage: Stage, pending: boolean): Action[] {
  if (!event.is_owner) return [];
  if (pending) return event.status === "draft" ? ["delete"] : [];
  if (event.status === "draft") return ["duplicate", "delete"];
  if (event.status === "cancelled") return [];
  if (stage === "进行中") return ["duplicate", "end", "cancel"];
  return stage === "已结束" ? ["duplicate"] : ["duplicate", "cancel"];
}

export function cancellationCount(event: OwnedEvent) {
  return event.member_count + event.pending_count + (event.waitlisted_count ?? 0);
}

function useOwnerActions({ event, onChange, route }: Workspace) {
  const request = useRef("");
  const command = useCommand();
  const path = "/events/" + event.id;
  const [reason, setReason] = useState("");
  function duplicate() {
    request.current ||= copyRequestId(event.id, newRequestId, session());
    return command.run<OwnedEvent>(
      path + "/duplicate?request_id=" + encodeURIComponent(request.current),
      "POST",
      undefined,
      (copy) => {
        try {
          session()?.removeItem("jiaoji-copy:" + event.id);
        } catch {
          // 复制已成功，不可因浏览器禁止清理会话存储而重复提交。
        }
        window.location.assign("/organizer/" + copy.id);
      },
    );
  }
  function execute(action: Action) {
    if (action === "duplicate") return duplicate();
    if (action === "delete")
      return command.run(path, "DELETE", undefined, () => window.location.assign("/events"));
    const input =
      action === "cancel" ? { confirm: true, reason: reason.trim() || undefined } : undefined;
    return command.run<OwnedEvent>(path + "/" + action, "POST", input, (saved) => {
      onChange(saved);
      route.close("overview");
    });
  }
  return { ...command, execute, reason, setReason };
}

export function OwnerActions({ event, stage, pending }: Workspace) {
  const available = availableActions(event, stage, pending);
  return (
    <>
      {available.includes("duplicate") && (
        <Item label="再办一场" value="照这场复制" href="#event-duplicate" action="复制" />
      )}
      {available.includes("end") && (
        <Item label="结束活动" value="提前进入回顾" href="#event-end" action="结束" />
      )}
      {available.includes("cancel") && (
        <Item
          label="取消活动"
          value={"将通知 " + cancellationCount(event) + " 人"}
          href="#event-cancel"
          action="取消"
        />
      )}
      {available.includes("delete") && (
        <Item label="删除草稿" value="删除后无法恢复" href="#event-delete" action="删除" />
      )}
    </>
  );
}

type ReasonProps = Pick<ReturnType<typeof useOwnerActions>, "busy" | "reason" | "setReason"> & {
  count: number;
};
function Reason({ count, busy, reason, setReason }: ReasonProps) {
  return (
    <>
      <p className="org-note">
        将通知 {count} 人，包括已报名、待审核、候补的人。仅发站内通知，不发短信或微信。
      </p>
      <label>
        取消原因（选填）
        <textarea
          className="ap-textarea"
          rows={3}
          maxLength={200}
          disabled={busy}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </>
  );
}

export function OwnerDialog(state: Workspace) {
  const { event, stage, pending, route } = state;
  const { busy, issue, execute, reason, setReason } = useOwnerActions(state);
  const key = route.anchor.replace(/^home-/, "");
  const action = availableActions(event, stage, pending).find((item) => item === key);
  if (!action) return null;
  const { name, hint, button } = actions[action];
  const count = cancellationCount(event);
  const label = issue && action === "duplicate" ? "继续上次复制" : "确认" + button;
  return (
    <Sheet title={name} close={() => route.close()} busy={busy}>
      <b>{event.info.title || "还没起名字的活动"}</b>
      <p>{hint}</p>
      {action === "cancel" && <Reason {...{ count, busy, reason, setReason }} />}
      {issue && (
        <p role="alert" className="ev-error">
          {issue} 请核对后重试。
        </p>
      )}
      <button
        type="button"
        className="host-primary"
        disabled={busy}
        data-danger={action !== "duplicate" || undefined}
        onClick={() => void execute(action)}
      >
        {busy ? "正在处理…" : label}
      </button>
    </Sheet>
  );
}
