import { CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import type { Workspace } from "../manage";
import { Sheet } from "./ui";
import type { Attendance } from "./overview-model";

export function projection(event: Workspace["event"], instance: string) {
  return (
    "/organizer/" +
    event.id +
    "/checkin/" +
    encodeURIComponent(instance) +
    "?code=" +
    encodeURIComponent(event.code ?? "")
  );
}
type SignInProps = {
  state: Workspace;
  visits?: Attendance;
  error?: string;
  retry: () => void;
};
export function SignInChoices({ state, visits, error, retry }: SignInProps) {
  const { event, route } = state;
  return (
    <Sheet title="签到码" close={() => route.close()}>
      {error && (
        <CloudState compact role="alert">
          {error}{" "}
          <button className="ap-link" onClick={retry}>
            重新读取
          </button>
        </CloudState>
      )}
      {!visits && !error && (
        <CloudState role="status" compact>
          正在核对签到板块…
        </CloudState>
      )}
      {visits && !visits.desks.length && (
        <>
          <CloudState compact>
            {visits.nextAt
              ? "签到尚未开放，请在开放时间后打开签到码。"
              : "目前没有可用的签到码。请检查签到板块和关联日程。"}
          </CloudState>
          <a className="console-secondary" href="#event-activities">
            去现场设置
          </a>
        </>
      )}
      {visits?.desks.map((desk) => (
        <a key={desk.id} className="console-secondary" href={projection(event, desk.id)}>
          <PropIcon name="ticket" />
          {desk.caption} · 打开签到码
        </a>
      ))}
    </Sheet>
  );
}
