import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { OwnNeeds, type EventSummary, type EventNeed } from "@jiaoji/schema";
import { activeNeeds, needsPath } from "@jiaoji/feature-discovery/needs";
import { eventPhase } from "@jiaoji/web-kit/lib/session";

async function readNeeds(id: string, owner: AbortSignal) {
  const signal = AbortSignal.any([owner, AbortSignal.timeout(15000)]);
  const result = await api(needsPath(id), "GET", undefined, signal);
  const data = OwnNeeds.safeParse(result);
  if (!data.success) throw new Error("暂时无法核对这场想找的人，请重新读取。");
  return data.data;
}

function useReadNeeds(id?: string) {
  const [data, update] = useState<OwnNeeds>();
  const [error, fail] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (!id) return;
    const owner = new AbortController();
    void readNeeds(id, owner.signal).then(
      (value) => {
        if (!owner.signal.aborted) update(value);
      },
      (reason) => {
        if (!owner.signal.aborted) fail(errorText(reason));
      },
    );
    return () => owner.abort();
  }, [id, revision]);
  function retry() {
    update(undefined);
    fail("");
    reload((value) => value + 1);
  }
  function apply(item: EventNeed) {
    update(
      (previous) =>
        previous && {
          ...previous,
          items: [item, ...previous.items.filter((row) => row.id !== item.id)],
        },
    );
  }
  return { data, error, retry, apply };
}

// Workspace 按人和场次重新挂载。通用画像与已结束活动都不请求本场需要。
export function useInterviewNeeds(event: EventSummary | null) {
  const id =
    event && event.state === "active" && eventPhase(event) !== "ended" ? event.id : undefined;
  const model = useReadNeeds(id);
  const items = id ? activeNeeds(model.data?.items ?? []) : [];
  const enabled = !!id && model.data?.writable !== false;
  return { ...model, id, enabled, items, missing: enabled && !items.length };
}
