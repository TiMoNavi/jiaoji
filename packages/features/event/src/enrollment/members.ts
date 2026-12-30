import type {
  AdmissionDecision,
  EventDuty,
  EventMember,
  MemberAction,
  OwnedEvent,
} from "@jiaoji/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { loadMembers } from "./data";
import { useResource } from "../manage/resources";

export type Filter = "active" | "pending" | "waitlisted" | "removed";
export type MemberMode = "people" | "checkin" | "admins";
export type BatchAction = AdmissionDecision["action"] | "promote";
export const memberBatchLimit = 1000;
type Result = { decision: AdmissionDecision } | undefined;
type DecisionChange = { ids: string[]; decision: AdmissionDecision } | { undo: string };

export function updateDecisions(items: EventMember[], change: DecisionChange) {
  const targets = "ids" in change ? new Set(change.ids) : undefined;
  return items.map((row) => {
    if ("undo" in change)
      return row.pending_decision?.id === change.undo ? { ...row, pending_decision: null } : row;
    if (row.pending_decision || !targets?.has(row.user_id)) return row;
    return { ...row, pending_decision: change.decision };
  });
}

function useMemberData(event: OwnedEvent) {
  const read = useCallback(() => loadMembers(event.id), [event.id]);
  const { data, error: readError, load, refresh, deny, replace } = useResource(read);
  const [issue, setError] = useState("");
  const error = [readError, issue].filter(Boolean).join(" ");
  const items = useMemo(() => data?.items.filter((item) => item.role === "member") ?? null, [data]);
  const latest = useRef(data);
  const [receipts] = useState(() => ({ by: "", undone: new Set<string>() }));
  useEffect(() => {
    latest.current = data;
  }, [data]);
  function mark(change: DecisionChange) {
    // 发送后名单已刷新时由随后的补读核实结果。撤销只清理同一编号的决定。
    if (!latest.current || ("decision" in change && data !== latest.current)) return;
    const items = updateDecisions(latest.current.items, change);
    if (items.every((row, i) => row === latest.current?.items[i])) return;
    latest.current = { items };
    replace(latest.current);
  }
  return { items, error, readError, setError, load, refresh, deny, mark, receipts };
}

export function useMemberList(event: OwnedEvent, mode: MemberMode = "people") {
  const data = useMemberData(event);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const review = mode === "people" && event.pending_count > 0;
  const [filter, setFilter] = useState<Filter>(review ? "pending" : "active");
  const ended =
    event.status === "published" &&
    !!event.info.ends_at &&
    Date.parse(event.info.ends_at) <= Date.now();
  return {
    ...data,
    event,
    notice,
    setNotice,
    filter,
    busy,
    ended,
    setBusy,
    setFilter,
    mode,
    locked: event.status !== "published",
  };
}

export type MemberList = ReturnType<typeof useMemberList>;

function failureMessage(list: MemberList, failure: unknown) {
  if (
    failure instanceof ApiFailure &&
    ["unauthorized", "forbidden", "not_found"].includes(failure.code)
  )
    list.deny(errorText(failure));
  list.setError(errorText(failure));
}

async function change(
  list: MemberList,
  work: () => Promise<unknown>,
  onChange?: () => void,
  waitForList = false,
) {
  if (list.busy || list.locked) return;
  list.setBusy(true);
  list.setNotice("");
  list.setError("");
  try {
    await work();
  } catch (failure) {
    failureMessage(list, failure);
  } finally {
    const refreshed = list.load();
    if (waitForList) await refreshed;
    list.setBusy(false);
    onChange?.();
  }
}

function body(action: MemberAction | "promote", member: EventMember, batch?: string[]) {
  if (!batch && action === "approve" && member.state === "removed")
    return { action, expected_state: "removed" };
  const expected = action === "remove" ? { expected_state: member.state } : {};
  if (batch) return { action, user_ids: batch, ...expected };
  const delay = action === "reject" || action === "remove" || action === "approve";
  return delay ? { action, undoable: true, ...expected } : { action };
}

async function submit(
  list: MemberList,
  ids: string[],
  action: MemberAction | "promote",
  batch: boolean,
) {
  const path = "/events/" + list.event.id + "/members/" + (batch ? "batch" : ids[0]);
  const member = list.items?.find((item) => item.user_id === ids[0]);
  if (!member) throw new Error("报名状态已变化，请刷新名单后再决定。");
  const packet = body(action, member, batch ? ids : undefined);
  try {
    const result = await api<Result>(path, "PATCH", packet, AbortSignal.timeout(15000));
    if (result?.decision) {
      list.receipts.by = result.decision.by;
      list.mark({ ids, decision: result.decision });
    } else if (action === "promote") list.setNotice("已递补，参加者会收到站内通知。");
    else if (action === "allow_reapply")
      list.setNotice("已允许重新报名。请让对方重新打开本场邀请，按当前规则报名或核验名单。");
    else if (action === "approve" && member?.state === "removed")
      list.setNotice("已放回报名名单。");
  } catch (error) {
    if (
      action === "approve" &&
      member?.state === "removed" &&
      error instanceof ApiFailure &&
      error.registrationRequired
    ) {
      throw new Error(
        "还有必答题未填写，无法直接放回。请点“允许重新报名”，让对方按当前规则补答。",
        { cause: error },
      );
    }
    throw error;
  }
}

async function undoReview(
  list: MemberList,
  path: string,
  decision_id: string,
  onChange: () => void,
) {
  if (list.locked) return;
  list.setError("");
  try {
    await api(path + "batch", "PATCH", { action: "undo", decision_id }, AbortSignal.timeout(15000));
    list.receipts.undone.add(decision_id);
    list.mark({ undo: decision_id });
    list.setNotice("已撤销，本次操作的对象不会收到通知。");
  } catch (error) {
    failureMessage(list, error);
  } finally {
    void list.load();
    onChange();
  }
}

export function memberActions(list: MemberList, onChange: () => void) {
  const path = "/events/" + list.event.id + "/members/";
  function setDuties(userId: string, duties: EventDuty[]) {
    return change(
      list,
      () => api(path + userId + "/duties", "PUT", { duties }, AbortSignal.timeout(15000)),
      onChange,
      true,
    );
  }
  function act(userId: string, action: MemberAction | "promote") {
    return change(list, () => submit(list, [userId], action, false), onChange);
  }
  function batch(ids: string[], action: BatchAction) {
    if (!ids.length) return Promise.resolve();
    if (ids.length > memberBatchLimit) {
      list.setError("一次最多处理 " + memberBatchLimit + " 人，请分批操作。");
      return Promise.resolve();
    }
    return change(list, () => submit(list, ids, action, true), onChange);
  }
  const undo = (id: string) => undoReview(list, path, id, onChange);
  return { act, setDuties, batch, undo };
}

export function approveAll(list: MemberList, onChange: () => void) {
  const pending = (list.items ?? []).filter(
    (row) => row.state === "pending" && !row.pending_decision,
  );
  return memberActions(list, onChange).batch(
    pending.slice(0, memberBatchLimit).map((row) => row.user_id),
    "approve",
  );
}

export function visibleMembers({ items, filter }: Pick<MemberList, "items" | "filter">) {
  const counts = { pending: 0, active: 0, removed: 0, waitlisted: 0 };
  for (const row of items ?? []) {
    if (row.state !== "left") counts[row.state]++;
  }
  // 服务端按锁内入队时间排序，浏览器重排会丢掉毫秒以下的先后。
  const shown = (items ?? []).filter((member) => member.state === filter);
  return { counts, shown };
}
