import { useState } from "react";
import type { Source, Receipt } from "./person-access";
import { ComposeWindow } from "./swipe/compose";
import { RequestDialog } from "./swipe/exchange";

export function Introduction({ source, close }: { source: Source; close: () => void }) {
  const [result, set] = useState<Receipt>();
  if (!result) return <ComposeWindow source={source} close={close} finish={set} />;
  return (
    <RequestDialog label="好友申请" busy={false} onClose={close}>
      <section className="jr-waiting">
        <p role="status">{result.text}</p>
        <a href={result.href}>查看收件箱</a>
        <button type="button" className="jr-back" onClick={close}>
          关闭
        </button>
      </section>
    </RequestDialog>
  );
}
