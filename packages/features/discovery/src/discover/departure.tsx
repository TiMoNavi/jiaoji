import { useEffect, useState, type MouseEvent } from "react";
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
    if (active) queue(() => visit);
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
