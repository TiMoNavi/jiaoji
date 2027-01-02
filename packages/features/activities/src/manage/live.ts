import { createContext, useContext, useEffect, useRef } from "react";
import type { ActivityView } from "@jiaoji/schema";
import { brief } from "./model";

export type PanelSummary = {
  id: string;
  title: string;
  open: boolean;
  detail: string;
  version: number;
};
export type ActivityUpdates = {
  revision?: number;
  enrollment?: number;
  onSummary?: (rows: PanelSummary[]) => void;
};

// 独立工作台不订阅主办方的通知。只有嵌入管理页时才按同一场的成员变化刷新。
export const MemberRevision = createContext<number | undefined>(undefined);
export const useMemberRevision = () => useContext(MemberRevision);

function summarize(item: ActivityView): PanelSummary {
  return {
    id: item.id,
    title: item.title,
    open: item.open,
    detail: brief(item),
    version: item.version,
  };
}

export function useManagedReads(
  props: ActivityUpdates,
  load: () => Promise<void>,
  items: ActivityView[] | null,
) {
  const { revision = 0, onSummary } = props;
  const pending = useRef(false);
  const again = useRef(false);
  useEffect(
    () => () => {
      again.current = false;
    },
    [load],
  );
  useEffect(() => {
    if (!revision) return;
    if (pending.current) {
      again.current = true;
      return;
    }
    const read = async () => {
      pending.current = true;
      do {
        again.current = false;
        await load();
      } while (again.current);
      pending.current = false;
    };
    void read();
  }, [load, revision]);
  useEffect(() => {
    if (!onSummary) return;
    onSummary((items ?? []).map(summarize));
  }, [items, onSummary]);
}
