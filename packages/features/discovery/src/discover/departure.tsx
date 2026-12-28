import { useLayoutEffect, useState } from "react";
import { skipDeparture } from "./deck-state";
import type { useHand } from "./hand";
import type { Route } from "./route";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
type Continue = () => void;
export function useSkipDeparture(
  hand: ReturnType<typeof useHand>,
  route: Route,
  busy: boolean,
  refresh: Continue,
) {
  const [gate] = useState(skipDeparture);
  const [retry, remember] = useState<Continue | "stale">();
  useLayoutEffect(() => () => gate.cancel(), [gate, hand.state.seen, route, busy]);
  function leave(visit: Continue) {
    gate.start(hand.commitSkip, visit, (issue) => {
      if (issue === "stale") remember("stale");
      else remember(() => visit);
    });
  }
  const stay = () => remember(undefined);
  function proceed() {
    stay();
    if (retry === "stale") gate.reload(refresh);
    else if (retry) leave(retry);
  }
  const dialog = retry && <SkipProblem expired={retry === "stale"} stay={stay} proceed={proceed} />;
  return { leave, dialog };
}

function SkipProblem({
  expired,
  stay,
  proceed,
}: {
  expired: boolean;
  stay: Continue;
  proceed: Continue;
}) {
  const title = expired ? "本场推荐有变化" : "跳过还没保存";
  return (
    <PaperDialog className="jr-dialog" label={title} onClose={stay}>
      <section className="jr-waiting">
        <h2>{title}</h2>
        <p role="alert">
          {expired
            ? "有一条推荐已失效。请刷新推荐后重新找人，刚才的问题不会自动发出。"
            : "请检查网络后重试，避免再次看到刚才跳过的人。"}
        </p>
        <button type="button" className="jr-accept" onClick={proceed}>
          {expired ? "刷新推荐" : "重试并继续"}
        </button>
        <button type="button" className="jr-back" onClick={stay}>
          留在这页
        </button>
      </section>
    </PaperDialog>
  );
}
