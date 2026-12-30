import { useCallback } from "react";
import { originalSource, widgetId, widgetsOfKind, widgetEntries } from "@jiaoji/schema";
import { listReports } from "@jiaoji/web-kit/event/report-content";
import type { Workspace } from "../manage";
import { useReload } from "./live";
import { useResource } from "./resources";

export function AlertLink({ event, live }: Workspace) {
  const { id, settings } = event;
  const sources = widgetsOfKind(widgetEntries(settings), originalSource("posting"))
    .map(widgetId)
    .join(",");
  const read = useCallback(async () => {
    const calls = sources
      .split(",")
      .filter(Boolean)
      .map((scope) => listReports(id, "post", "manage", undefined, scope));
    const pages = await Promise.allSettled([...calls, listReports(id, "team", "manage")]);
    const pending = pages.some(
      (page) =>
        page.status === "fulfilled" && page.value.items.some((item) => item.status === "pending"),
    );
    if (!pending && pages.some((page) => page.status === "rejected"))
      throw new Error("举报状态暂时无法核对");
    return pending;
  }, [id, sources]);
  const { data, error, refresh } = useResource(read);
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
