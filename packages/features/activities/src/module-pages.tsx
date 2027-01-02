"use client";
import { CloudState } from "@jiaoji/web-kit/sky";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { ActivityKind, ActivityView } from "@jiaoji/schema";
import type { BlockProps } from "./activity-types";
import type { PanelProps } from "./manage/panel";
import { pages } from "./generated/extensions/pages";

export type MemberPage<A extends ActivityView> = BlockProps<A> & {
  applicationId?: string;
  onHandled?: () => void;
};
export type SettingsPage<A extends ActivityView> = PanelProps & { activity: A };
type Views<A extends ActivityView> = {
  Member: ComponentType<MemberPage<A>>;
  Settings: ComponentType<SettingsPage<A>>;
};
const pageLoaders: {
  [K in ActivityKind]: () => Promise<Views<Extract<ActivityView, { kind: K }>>>;
} = pages;
// 只缓存组件代码。场次内容始终以当前请求和服务端权限为准。
const loaded = new Map<ActivityKind, Views<ActivityView>>();
export async function loadPages(kind: ActivityKind): Promise<Views<ActivityView>> {
  const existing = loaded.get(kind);
  if (existing) return existing;
  const views = (await pageLoaders[kind]()) as Views<ActivityView>;
  loaded.set(kind, views);
  return views;
}

type Props = { kind: ActivityKind; children: (pages: Views<ActivityView>) => ReactNode };

/** 切换时只在本板块加载完成后挂载目标定位和表单，过期响应不能覆盖新板块。 */
function usePages(kind: ActivityKind) {
  const [result, setResult] = useState<
    { kind: ActivityKind; views: Views<ActivityView> | null } | undefined
  >(() => {
    const views = loaded.get(kind);
    return views ? { kind, views } : undefined;
  });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    void loadPages(kind).then(
      (views) => {
        if (alive) setResult({ kind, views });
      },
      () => {
        if (alive) setResult({ kind, views: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [kind, retry]);
  const reload = () => {
    setResult(undefined);
    setRetry((n) => n + 1);
  };
  return { result, reload };
}

export function ModulePages({ kind, children }: Props) {
  const { result, reload } = usePages(kind);
  if (result?.kind !== kind)
    return (
      <CloudState className="ac-loading" compact role="status">
        正在打开…
      </CloudState>
    );
  if (!result.views)
    return (
      <CloudState compact role="alert" className="ac-error">
        这项内容暂时打不开，请检查网络后再试。
        <button type="button" className="ac-link" onClick={reload}>
          重新加载
        </button>
      </CloudState>
    );
  return children(result.views);
}
