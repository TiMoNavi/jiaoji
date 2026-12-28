import { useEffect, useLayoutEffect, useState, type MouseEvent } from "react";
import { skipDeparture } from "./deck-state";
import type { useHand } from "./hand";
import type { Route } from "./route";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import type { useSwipeRequests } from "../swipe";

type Requests = ReturnType<typeof useSwipeRequests>;
type Continue = () => void;

function useGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

function plainLink(event: MouseEvent<HTMLElement>) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    !(event.target instanceof Element)
  )
    return;
  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
  if (link.origin === location.origin) return link.href;
}

// 换批或切到星球会卸载刷卡页。等本人撤回或收到送达回执，再执行原操作。
// 出错或有反向来信时留在原页，不能跳过提示或替本人确认。
export function useDeparture({ pending, sending, interrupted, undo }: Requests) {
  const [destination, queue] = useState<Continue>();
  const active = !!pending || sending;
  useGuard(active);
  useEffect(() => {
    if (!destination || (active && !interrupted)) return;
    queue(undefined);
    if (!interrupted) destination();
  }, [destination, active, interrupted]);

  function go(visit: Continue) {
    if (active) queue((previous) => previous ?? visit);
    else visit();
  }

  function follow(event: MouseEvent<HTMLElement>) {
    if (!active) return;
    const href = plainLink(event);
    if (!href) return;
    event.preventDefault();
    go(() => location.assign(href));
  }

  const stay = () => queue(undefined);
  const dialog = destination && active && !interrupted && (
    <Waiting pending={!!pending} stay={stay} undo={undo} />
  );
  return { go, follow, dialog };
}

function Waiting({ pending, stay, undo }: { pending: boolean; stay: Continue; undo: Continue }) {
  const title = pending ? "这条请求还可以撤回" : "正在发送请求";
  return (
    <PaperDialog className="jr-dialog" label={title} onClose={stay}>
      <section className="jr-waiting">
        <h2>{title}</h2>
        <p role="status">发出后会自动继续。{pending && "现在撤回，对方不会收到。"}</p>
        {pending && (
          <button type="button" className="jr-accept" onClick={undo}>
            撤回并继续
          </button>
        )}
        <button type="button" className="jr-back" onClick={stay}>
          留在这页
        </button>
      </section>
    </PaperDialog>
  );
}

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
