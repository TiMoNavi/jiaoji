import { Cloud } from "@jiaoji/web-kit/sky";
import type { Receipt } from "./receipt";
import { Success } from "./success";

type Props = { receipt?: Receipt; code: string; retry: () => void };

function announcement(receipt?: Receipt) {
  return receipt?.done
    ? [receipt.message, receipt.title].filter(Boolean).join(" · ")
    : (receipt?.message ?? "正在核对你的签到记录…");
}

// 核对到完成始终保留同一处播报节点，成功时使用凭条展示可见的标题和时间。
export function ScanResponse({ receipt, code, retry }: Props) {
  return (
    <section className={receipt?.done ? undefined : "act-screen ec-receipt"}>
      {!receipt?.done && (
        <>
          <Cloud pose={receipt ? "find" : "sleep"} className="sky-float" eager />
          <h1>现场签到</h1>
        </>
      )}
      <p
        key="scan-status"
        role="status"
        aria-atomic="true"
        className={receipt?.done ? "jr-announcement" : undefined}
      >
        {announcement(receipt)}
      </p>
      {receipt?.done ? (
        <Success page record={receipt.record} code={code} />
      ) : (
        receipt && (
          <>
            {receipt.retry && (
              <button type="button" className="ev-primary" onClick={retry}>
                重试签到
              </button>
            )}
            <a className="ev-ghost" href={code ? "/e/" + encodeURIComponent(code) : "/events"}>
              {code ? "打开活动主页" : "去我的活动"}
            </a>
          </>
        )
      )}
    </section>
  );
}
