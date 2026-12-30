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
type Result = { decision: AdmissionDecision } | undefined;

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
  function mark(ids: string[], decision: AdmissionDecision | null) {
    if (!latest.current) return;
    const targets = new Set(ids);
    const next = latest.current.items.map((row) =>
      targets.has(row.user_id) ? { ...row, pending_decision: decision } : row,
    );
    latest.current = { items: next };
    replace(latest.current);
  }
  return { items, error, readError, setError, load, refresh, deny, mark, receipts };
}

export function useMemberList(event: OwnedEvent, mode: MemberMode = "people") {
  const data = useMemberData(event);
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState("");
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
    removing,
    filter,
    busy,
    ended,
    setBusy,
    setFilter,
    setRemoving,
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
  list.setRemoving("");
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

function body(action: MemberAction | "promote", member?: EventMember) {
  const delay =
    action === "reject" ||
    action === "remove" ||
    (action === "approve" && member?.state === "pending");
  return delay ? { action, undoable: true } : { action };
}

async function submit(
  list: MemberList,
  ids: string[],
  action: MemberAction | "promote",
  batch: boolean,
) {
  const path = "/events/" + list.event.id + "/members/" + (batch ? "batch" : ids[0]);
  const member = list.items?.find((item) => item.user_id === ids[0]);
  const packet = batch ? { action, user_ids: ids } : body(action, member);
  try {
    const result = await api<Result>(path, "PATCH", packet, AbortSignal.timeout(15000));
    if (result?.decision) {
      list.receipts.by = result.decision.by;
      list.mark(ids, result.decision);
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
    const affected = list.items?.filter((row) => row.pending_decision?.id === decision_id);
    list.receipts.undone.add(decision_id);
    list.mark(affected?.map((row) => row.user_id) ?? [], null);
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
    pending.map((row) => row.user_id),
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
