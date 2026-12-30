import { Scene } from "../../outcomes/scene";
import { Arrival } from "./arrival";
import { checkinSource, type Attendance } from "./receipt";
import "./success.css";

type Props = {
  record: Attendance;
  code: string;
  page?: boolean;
  zone?: string;
  details?: string;
};

function LocalTime({ at, zone, page }: { at: string; zone?: string; page?: boolean }) {
  const Label = page ? "h2" : "h3";
  const date = new Date(at);
  const time = date.toLocaleTimeString("zh-CN", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const day = date.toLocaleDateString("zh-CN", {
    timeZone: zone,
    month: "long",
    day: "numeric",
    weekday: "short",
  });
  return (
    <div className="jr-moment">
      <Label className="jr-origin">
        {zone ? "首次签到 · 活动当地时间" : "首次签到 · 当地时间"}
      </Label>
      <div role="status">
        <time dateTime={at}>{time}</time>
        <span>{day}</span>
      </div>
    </div>
  );
}

function Facts({ record, details }: Pick<Props, "record" | "details">) {
  const { gate, session, source, reference } = record;
  return (
    <>
      <dl className="jr-facts">
        <div>
          <dt>签到场次</dt>
          <dd>
            {gate}
            {session && session !== gate && <span>{session}</span>}
            {details && <span>{details}</span>}
          </dd>
        </div>
        {source && (
          <div>
            <dt>签到方式</dt>
            <dd>{checkinSource(source)}</dd>
          </div>
        )}
        {reference && (
          <div>
            <dt>我的核对号</dt>
            <dd className="jr-reference">{reference}</dd>
          </div>
        )}
      </dl>
      {reference && <p className="jr-help">核对号只用来区分同名者，不能验证身份。</p>}
    </>
  );
}

export function Success({ record, code, page, zone, details }: Props) {
  return (
    <Scene
      art={<Arrival />}
      palette="mint"
      page={page}
      ticket
      code={code}
      title="签到成功"
      note="已记录本次到场，重复扫码不会多记。"
    >
      <LocalTime at={record.at} zone={zone} page={page} />
      <Facts record={record} details={details} />
    </Scene>
  );
}
