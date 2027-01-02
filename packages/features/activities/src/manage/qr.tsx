import { CloudState } from "@jiaoji/web-kit/sky";
import { errorText } from "@jiaoji/api-client";
import type { CheckinCode } from "@jiaoji/schema";
import qrcode from "qrcode-generator";
import { memo, useEffect, useState } from "react";
import { useNow } from "./commands";
import { activityPath, request } from "./network";
import { checkinUrl } from "./routes";

type Props = { eventId: string; activityId: string; code: string };

function useCode({ eventId, activityId, code }: Props) {
  const [round, setRound] = useState(0);
  const [image, setImage] = useState<{ url: string; until: number }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function refresh() {
      try {
        const image = await fetchCode({ eventId, activityId, code });
        if (stopped) return;
        setImage(image);
        setError("");
        timer = setTimeout(() => void refresh(), Math.max(300, image.until - Date.now() + 100));
      } catch (reason) {
        if (stopped) return;
        setImage(undefined);
        setError(errorText(reason));
        timer = setTimeout(() => void refresh(), 10_000);
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [eventId, activityId, code, round]);
  return {
    image,
    error,
    retry: () => {
      setError("");
      setRound((n) => n + 1);
    },
  };
}

export function RotatingQr(props: Props) {
  const { image, error, retry } = useCode(props);
  const now = useNow();
  if (error)
    return (
      <CloudState role="alert" pose="find">
        <p>{error}</p>
        <button className="ev-ghost" type="button" onClick={retry}>
          重新取码
        </button>
      </CloudState>
    );
  const seconds = image ? Math.ceil((image.until - now) / 1000) : 0;
  return (
    <div className="ec-code">
      <strong>用手机扫码签到</strong>
      {image && seconds > 0 ? (
        <Qr value={image.url} />
      ) : (
        <CloudState className="act-qr" role="status">
          正在更新签到码…
        </CloudState>
      )}
      <small>{seconds > 0 ? `${seconds} 秒后自动换码` : "请稍候"} · 重复扫码只记一次</small>
    </div>
  );
}

const Qr = memo(function Qr({ value }: { value: string }) {
  const code = qrcode(0, "M");
  code.addData(value);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }
  return (
    <svg
      className="act-qr"
      role="img"
      aria-label="签到二维码"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      shapeRendering="crispEdges"
    >
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#17142e" />
    </svg>
  );
});

async function fetchCode({ eventId, activityId, code }: Props) {
  const started = Date.now();
  const token = await request<CheckinCode>(activityPath(eventId, activityId) + "/code");
  const url = checkinUrl(window.location.origin, {
    eventId,
    activityId,
    code,
    token: token.token,
  });
  const until = started + token.refresh_in * 1000;
  return { url, until };
}
