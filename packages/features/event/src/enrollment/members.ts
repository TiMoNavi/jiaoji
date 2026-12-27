import type { EventDuty, EventMember, MemberAction, OwnedEvent } from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { loadMembers } from "./data";

type Filter = "all" | "pending" | "removed";

function useMemberData(event: OwnedEvent) {
  const [items, setItems] = useState<EventMember[] | null>(null);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const deny = useCallback((reason: string) => {
    revision.current++;
    setItems(null);
    setError(reason);
  }, []);
  const load = useCallback(async () => {
    const turn = ++revision.current;
    try {
      const data = await loadMembers(event.id);
      if (turn === revision.current) setItems(data.items.filter((item) => item.role === "member"));
    } catch (failure) {
      if (turn === revision.current) deny(errorText(failure));
    }
  }, [event.id, deny]);
  useEffect(() => {
    void load();
    return () => {
      revision.current++;
    };
  }, [load]);
  return { items, error, setError, load, deny };
}

export function useMemberList(event: OwnedEvent) {
  const data = useMemberData(event);
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>(event.pending_count > 0 ? "pending" : "all");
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
  };
}

export type MemberList = ReturnType<typeof useMemberList>;

async function change(list: MemberList, work: () => Promise<unknown>, onChange?: () => void) {
  if (list.busy) return;
  list.setBusy(true);
  list.setNotice("");
  list.setError("");
  list.setRemoving("");
  try {
    await work();
  } catch (failure) {
    list.setError(errorText(failure));
  } finally {
    await list.load();
    list.setBusy(false);
    onChange?.();
  }
}

async function applyAction(list: MemberList, userId: string, action: MemberAction) {
  const path = "/events/" + list.event.id + "/members/" + userId;
  const member = list.items?.find((item) => item.user_id === userId);
  try {
    await api(path, "PATCH", { action }, AbortSignal.timeout(15000));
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
  if (action === "allow_reapply") {
    list.setNotice("已允许重新报名。请让对方重新打开本场邀请，按当前规则报名或核验名单。");
  }
}

export function memberActions(list: MemberList, onChange: () => void) {
  const path = "/events/" + list.event.id + "/members/";
  function setDuties(userId: string, duties: EventDuty[]) {
    return change(list, () =>
      api(path + userId + "/duties", "PUT", { duties }, AbortSignal.timeout(15000)),
    );
  }
  function act(userId: string, action: MemberAction) {
    return change(list, () => applyAction(list, userId, action), onChange);
  }
  return { act, setDuties };
}

export function approveAll(list: MemberList, onChange: () => void) {
  return change(
    list,
    async () => {
      const pending = (list.items ?? []).filter((member) => member.state === "pending");
      for (const member of pending) {
        const path = "/events/" + list.event.id + "/members/" + member.user_id;
        await api(path, "PATCH", { action: "approve" }, AbortSignal.timeout(15000));
      }
    },
    onChange,
  );
}
export function visibleMembers({ items, filter }: MemberList) {
  const order = { pending: 0, active: 1, removed: 2, left: 3 };
  const all = [...(items ?? [])].sort((a, b) => order[a.state] - order[b.state]);
  const counts = {
    all: all.filter((m) => m.state === "active" || m.state === "pending").length,
    pending: all.filter((m) => m.state === "pending").length,
    removed: all.filter((m) => m.state === "removed").length,
  };
  const shown = all.filter((member) =>
    filter === "all"
      ? member.state === "active" || member.state === "pending"
      : member.state === filter,
  );
  return { counts, shown };
}
