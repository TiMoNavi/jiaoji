import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { blockDefinition, type ActivityList, type OnsitePeople } from "@jiaoji/schema";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MemberList } from "../../enrollment/members";
import { useResource } from "../resources";
import { useReload } from "../live";

export function attendanceDesks(data: ActivityList) {
  if (data.role !== "organizer") return [];
  return data.items.flatMap((item) => {
    const block = blockDefinition(item.kind);
    if (
      !block.provides.includes("attendees") ||
      !block.home.checkInDesk ||
      !block.actions.mark?.includes("organizer") ||
      !("checked_in_at" in item.data)
    )
      return [];
    const records = (item.data.present ?? []).filter((entry) => !entry.historical);
    const title = [item.title, item.data.session_label].filter(Boolean).join(" · ");
    const opensAt =
      "opens_at" in item.config && typeof item.config.opens_at === "string"
        ? item.config.opens_at
        : undefined;
    return [
      {
        id: item.id,
        title,
        open: item.open,
        opensAt,
        done: new Map(records.map((row) => [row.user_id, row.at])),
      },
    ];
  });
}

function useOpening(opensAt: string | undefined, refresh: () => unknown) {
  const [, tick] = useState(0);
  const until = opensAt ? Date.parse(opensAt) - Date.now() : 0;
  useEffect(() => {
    if (until <= 0) return;
    const timer = setTimeout(
      () => {
        tick((value) => value + 1);
        void refresh();
      },
      Math.min(until + 100, 2_000_000_000),
    );
    return () => clearTimeout(timer);
  }, [until, refresh]);
  return until > 0 ? opensAt : undefined;
}

function useDesks(list: MemberList, revision: number) {
  const { filter, event, mode, locked } = list;
  const enabled = filter === "active" && mode !== "admins" && !locked;
  const path = "/events/" + event.id + "/activities";
  const read = useCallback(
    async (signal: AbortSignal) => {
      if (!enabled) return [];
      const data = await api<ActivityList>(path, "GET", undefined, signal);
      return attendanceDesks(data);
    },
    [path, enabled],
  );
  const records = useResource(read);
  useReload(revision, records.refresh);
  const [id, choose] = useState("");
  const desks = enabled ? (records.data ?? []) : [];
  const desk = desks.find((row) => row.id === id) ?? desks.find((row) => row.open) ?? desks[0];
  const opens = useOpening(desk?.opensAt, records.refresh);
  const missing = mode === "checkin" && enabled && records.data && !desk && !records.error;
  return { path, desks, desk, choose, records, opens, missing };
}

function usePeople(path: string, revision: number) {
  const read = useCallback(
    async (signal: AbortSignal) => {
      if (!path) return;
      const data = await api<OnsitePeople>(path + "/people", "GET", undefined, signal);
      return { path, people: new Map(data.items.map((person) => [person.user_id, person])) };
    },
    [path],
  );
  const resource = useResource(read);
  useReload(revision, resource.refresh);
  return { ...resource, people: resource.data?.path === path ? resource.data.people : undefined };
}

type Attempt = { present: boolean; at?: string; request_id: string };

export function markAttendance() {
  const pending = new Map<string, Attempt>();
  return async (
    path: string,
    user_id: string,
    present: boolean,
    checkin_ref: string,
    at?: string,
  ) => {
    const input = { user_id, present, checkin_ref };
    const key = JSON.stringify([path, user_id, checkin_ref]);
    const previous = pending.get(key);
    // 换向或签到记录已变化，上一条即使丢了响应也不能再重放。
    const attempt =
      previous?.present === present && previous.at === at
        ? previous
        : { present, at, request_id: newRequestId() };
    pending.set(key, attempt);
    try {
      await api(
        path + "/actions",
        "POST",
        { action: "mark", input, request_id: attempt.request_id },
        AbortSignal.timeout(15000),
      );
    } catch (error) {
      if (error instanceof ApiFailure && error.code !== "network" && pending.get(key) === attempt)
        pending.delete(key);
      throw error;
    }
    if (pending.get(key) === attempt) pending.delete(key);
  };
}

export function attendanceKey(
  { desk, references }: Pick<Attendance, "desk" | "references">,
  id: string,
) {
  return JSON.stringify([desk?.id, id, references?.get(id)?.checkin_ref, desk?.done.get(id)]);
}

export function useAttendance(list: MemberList, revision: number, enrollment: number) {
  const { path, desks, desk, choose, records, opens, missing } = useDesks(
    list,
    revision + enrollment,
  );
  const url = desk && !opens ? path + "/" + desk.id : "";
  const roster = usePeople(url, revision + enrollment);
  const send = useRef(markAttendance());
  const references = roster.people;
  const reload = () => {
    void records.load();
    void roster.load();
  };
  async function mark(ids: string[], present: boolean) {
    if (list.busy || !desk || !references || list.locked) return;
    list.setBusy(true);
    list.setError("");
    list.setNotice("");
    let finished = 0;
    try {
      for (const id of ids) {
        const ref = references.get(id)?.checkin_ref;
        if (!ref) throw new Error("核对号已变，请刷新名单后再试。");
        await send.current(url, id, present, ref, desk.done.get(id));
        finished++;
      }
      list.setNotice(present ? "已为 " + finished + " 人补签。" : "已撤销签到。");
    } catch (error) {
      const prefix = finished ? "已补签 " + finished + " 人。其余人请重新核对。" : "";
      list.setError(prefix + errorText(error));
    } finally {
      list.setBusy(false);
      reload();
    }
  }
  const error = records.error || (desk && roster.error);
  return { desks, desk, choose, references, mark, error, reload, opens, missing };
}

export type Attendance = ReturnType<typeof useAttendance>;
