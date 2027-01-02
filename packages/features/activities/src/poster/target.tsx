import { CloudState } from "@jiaoji/web-kit/sky";
import { createContext, useContext } from "react";
import type { ActivityKind, ActivityView } from "@jiaoji/schema";
import type { PosterTarget } from "@jiaoji/web-kit/poster";
import type { MemberContext } from "../activity-types";
import { ModulePages } from "../module-pages";

const Destination = createContext<string | undefined>(undefined);

export function ExpiredPoster() {
  return (
    <CloudState className="ac-empty" role="status">
      这张海报已失效，请返回活动主页查看其他安排。
    </CloudState>
  );
}

export function exactActivity(items: ActivityView[], { kind, activity }: PosterTarget) {
  const matches = items.filter((item) => item.id === activity);
  const [item] = matches;
  if (matches.length !== 1 || !item?.open || item.kind !== kind) return;
  const opens = "opens_at" in item.config && item.config.opens_at;
  if (opens && !(Date.parse(opens) <= Date.now())) return;
  return item;
}

type Props = {
  context: MemberContext;
  kind?: ActivityKind;
  preferredId?: string;
  exitOnly?: boolean;
  poster: PosterTarget | null;
};

/** 每次刷新按原实例和原对象重新定位，不能走普通切换器的备选和退出入口。 */
export function PosterDestination({ context, kind, preferredId, exitOnly, poster }: Props) {
  if (!poster || exitOnly || kind !== poster.kind || preferredId !== poster.activity)
    return <ExpiredPoster />;
  const activity = exactActivity(context.items, poster);
  if (!activity) return <ExpiredPoster />;
  return (
    <ModulePages key={activity.id} kind={activity.kind}>
      {({ Member }) => (
        <Destination.Provider value={poster.target} key={poster.target}>
          <Member activity={activity} {...context} />
        </Destination.Provider>
      )}
    </ModulePages>
  );
}

export function usePosterObject<T extends { id: string; hidden?: boolean }>(items: T[]) {
  const target = useContext(Destination);
  if (target === undefined) return undefined;
  const matches = items.filter((item) => item.id === target);
  if (matches.length !== 1 || matches[0]?.hidden) return null;
  return matches[0] ?? null;
}
