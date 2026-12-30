import type { AdmissionDecision, EventMember } from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@jiaoji/api-client";
import { useResource } from "../resources";
import type { MemberList } from "../../enrollment/members";

type Receipt = AdmissionDecision & { targets: EventMember[] };
const labels = { approve: "通过", reject: "不通过", remove: "移出" };

export function groupReceipts(items: EventMember[]) {
  const groups = new Map<string, Receipt>();
  for (const row of items) {
    const decision = row.pending_decision;
    if (!decision) continue;
    const group = groups.get(decision.id) ?? { ...decision, targets: [] };
    group.targets.push(row);
    groups.set(group.id, group);
  }
  return [...groups.values()].sort((a, b) => b.due.localeCompare(a.due));
}

export function outcome(receipt: Receipt, items: EventMember[]) {
  const states = new Map(items.map((row) => [row.user_id, row.state]));
  const current = receipt.targets.map((row) => states.get(row.user_id));
  const queued = current.filter((state) => state === "waitlisted").length;
  if (
    receipt.action === "approve" &&
    current.every((state) => state === "active" || state === "waitlisted")
  )
    return queued ? "已通过，其中 " + queued + " 人排入候补。" : "已通过，参加者会收到站内通知。";
  if (receipt.action === "reject" && current.every((state) => !state)) return "已处理，不通过。";
  if (receipt.action === "remove" && current.every((state) => state === "removed"))
    return "已移出。";
  return "操作未全部生效，请核对当前名单、名额和必答题后重试。";
}

function useFeedback(list: MemberList) {
  const { items, setNotice, receipts } = list;
  const prior = useRef<Receipt[]>([]);
  useEffect(() => {
    if (!items) {
      prior.current = [];
      return;
    }
    const next = groupReceipts(items);
    const completed = prior.current.filter(
      (row) =>
        !next.some(({ id }) => id === row.id) &&
        !receipts.undone.delete(row.id) &&
        Date.parse(row.due) <= Date.now(),
    );
    if (completed.length)
      setNotice([...new Set(completed.map((row) => outcome(row, items)))].join(" "));
    prior.current = next;
  }, [items, setNotice, receipts]);
}

function useRemaining(due: string, refresh: () => unknown) {
  const until = Date.parse(due);
  const [now, update] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => {
      update(Date.now());
      if (Date.now() >= until) clearInterval(tick);
    }, 250);
    // 统一更新通道断线时，也在本次操作生效后补读一次。
    const check = setTimeout(() => void refresh(), Math.max(0, until - Date.now()) + 1000);
    return () => {
      clearInterval(tick);
      clearTimeout(check);
    };
  }, [until, refresh]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

type Props = { list: MemberList; undo: (id: string) => Promise<void> };
export function mayUndo(owner: boolean, actor: string | undefined, decision: AdmissionDecision) {
  return owner || actor?.toLowerCase() === decision.by.toLowerCase();
}

function UndoBar({ list, undo, receipt, actor }: Props & { receipt: Receipt; actor?: string }) {
  const [sending, send] = useState(false);
  async function cancel() {
    send(true);
    try {
      await undo(receipt.id);
    } finally {
      send(false);
    }
  }
  const seconds = useRemaining(receipt.due, list.refresh);
  const targets = receipt.targets;
  const who = targets.length > 1 ? targets.length + " 人" : targets[0].display_name;
  return (
    <div className="attendee-receipt">
      <span>
        {who} · {labels[receipt.action]}
        <small>{seconds ? "尚未通知对方" : "正在处理，请稍候"}</small>
      </span>
      {seconds && mayUndo(list.event.is_owner, actor, receipt) ? (
        <button type="button" disabled={sending} onClick={() => void cancel()}>
          撤销（{seconds}）
        </button>
      ) : seconds ? (
        <small>其他管理员正在处理</small>
      ) : (
        <button type="button" onClick={() => void list.refresh()}>
          刷新
        </button>
      )}
    </div>
  );
}

export function Receipts({ list, undo }: Props) {
  useFeedback(list);
  const owner = list.event.is_owner;
  const read = useCallback(
    async (signal: AbortSignal) => {
      if (!owner) return api<{ id: string }>("/account/me", "GET", undefined, signal);
    },
    [owner],
  );
  const account = useResource(read);
  const actor = account.data?.id ?? list.receipts.by;
  if (list.locked || !list.items) return null;
  const receipts = groupReceipts(list.items);
  if (!receipts.length) return null;
  return (
    <div className="attendee-receipts" role="status">
      {!actor && account.error && (
        <button type="button" onClick={() => void account.load()}>
          无法核对撤销权限，重新读取
        </button>
      )}
      {receipts.map((receipt) => (
        <UndoBar key={receipt.id} receipt={receipt} list={list} undo={undo} actor={actor} />
      ))}
    </div>
  );
}
