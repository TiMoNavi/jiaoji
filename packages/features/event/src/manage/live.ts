import { useEffect, useRef, useState } from "react";
import { changesAfter, initialVersion, watchOrganizer, type Connection } from "./updates";

export type PanelSummary = {
  id: string;
  title: string;
  open: boolean;
  detail: string;
  version: number;
};

export function useOrganizerUpdates(eventId: string) {
  const [versions, set] = useState(initialVersion);
  const [status, show] = useState<Connection>("connecting");
  const [boards, summary] = useState<PanelSummary[]>([]);
  useEffect(
    () =>
      watchOrganizer(eventId, {
        refresh: (changes) => set((current) => changesAfter(current, changes)),
        status: show,
      }),
    [eventId],
  );
  return { versions, status, boards, summary };
}

/** 未编辑时跟随远端值，手填后保留输入。服务端回传同值才解除本地草稿。 */
export function useLiveField(saved: string) {
  const [draft, setDraft] = useState<string>();
  useEffect(() => {
    if (saved === draft) setDraft(undefined);
  }, [saved, draft]);
  return [draft ?? saved, setDraft] as const;
}

export function useSetupChanges(boards: PanelSummary[], refresh: () => unknown) {
  const last = useRef<string | undefined>(undefined);
  const key = JSON.stringify(boards.map(({ id, version }) => [id, version]));
  useEffect(() => {
    if (last.current !== undefined && last.current !== key) void refresh();
    last.current = key;
  }, [key, refresh]);
}

export function useReload(version: number, work: () => unknown) {
  useEffect(() => {
    if (version) void work();
  }, [version, work]);
}
