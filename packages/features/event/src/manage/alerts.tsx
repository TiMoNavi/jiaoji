import { originalSource, widgetId, widgetsOfKind, widgetEntries } from "@jiaoji/schema";
import type { Workspace } from "../manage";
import { useReload } from "./live";
import { usePendingReport } from "./report-requests";

export function AlertLink({ event, live }: Workspace) {
  const { id, settings } = event;
  const sources = widgetsOfKind(widgetEntries(settings), originalSource("posting")).map(widgetId);
  const { data, error, refresh } = usePendingReport(id, sources, true);
  useReload(live.versions.notification, refresh);
  if (error)
    return (
      <p className="ap-hint" role="alert">
        {error}{" "}
        <button className="ap-link" onClick={refresh}>
          重试
        </button>
      </p>
    );
  if (!data) return null;
  return (
    <a className="console-alert" href="#event-moderation">
      有新举报需要核查 <b>去处理</b>
    </a>
  );
}
