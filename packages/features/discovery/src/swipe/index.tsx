"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { reactTo } from "../discover/requests";
import type { Receipt } from "../person-access";
import { swipeDelay } from "./delay";
import { connected, failed, sent, type Notice, type Panel, type Target } from "./result";
import { emptyRequest, sendRequest, swipeSource } from "./requests";
import { ComposeWindow } from "./compose";
import { ExchangeConfirmation } from "./exchange";
import { RequestNotice, SendingNotice, WithdrawNotice } from "./notices";

type Options = {
  event: string;
  onChanged: () => void;
  onAdvance: (id: string) => void;
  onUndo: (id: string) => void;
  onExpired: (id: string) => void;
};

function useQueue<T>(event: string, retain?: (item: T) => boolean) {
  const [items, update] = useState<T[]>([]);
  useEffect(() => update([]), [event]);
  const show = useCallback(
    (next: T) => update((all) => [...(retain ? all.filter(retain) : all), next]),
    [retain],
  );
  const dismiss = useCallback(() => update((all) => all.slice(1)), []);
  function clearResults() {
    if (retain) update((all) => all.filter(retain));
  }
  return { current: items[0], show, dismiss, clearResults };
}

const isProblem = (notice: Notice) => !!notice.problem;
function useInbox(event: string) {
  const panels = useQueue<Panel>(event);
  // 新结果覆盖旧的成功提示；错误、待处理的反向请求不能因连续滑动被吞掉。
  const notices = useQueue<Notice>(event, isProblem);
  return { panels, notices };
}

type Inbox = ReturnType<typeof useInbox>;

function useDelivery(options: Options, { panels, notices }: Inbox) {
  const { event, onChanged, onAdvance } = options;
  const posts = useRef(new Map<string, AbortController>());
  const [sending, track] = useState(false);
  useEffect(() => {
    const active = posts.current;
    return () => {
      for (const request of active.values()) request.abort();
      active.clear();
    };
  }, [event]);

  function finish(target: Target, receipt: Receipt, withMessage: boolean) {
    const { person, advance } = target;
    onChanged();
    if (receipt.status === "incoming")
      return panels.show({ ...target, mode: "confirm", id: receipt.id });
    notices.show(sent(person, receipt, withMessage));
    if (advance) onAdvance(person.id);
    markInterest(event, person, notices.show);
  }

  async function send(person: DiscoveryPerson) {
    if (posts.current.has(person.id)) return;
    const controller = new AbortController();
    posts.current.set(person.id, controller);
    track(true);
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      const receipt = await sendRequest(event, person, emptyRequest(), signal);
      if (!controller.signal.aborted) finish({ person, advance: false }, receipt, false);
    } catch (error) {
      if (!controller.signal.aborted) notices.show(failed(person, error));
    } finally {
      if (posts.current.get(person.id) === controller) posts.current.delete(person.id);
      if (!controller.signal.aborted) track(posts.current.size > 0);
    }
  }
  return { finish, send, sending };
}

function markInterest(event: string, person: DiscoveryPerson, notice: (item: Notice) => void) {
  void reactTo(event, person, "interested").catch(() =>
    notice({
      text: "请求已处理，兴趣未记下，请刷新推荐页面。",
      problem: true,
    }),
  );
}

type Delivery = ReturnType<typeof useDelivery>;
function useWaiting(event: string) {
  const [delay] = useState(swipeDelay);
  const [pending, wait] = useState<DiscoveryPerson>();
  useEffect(() => {
    wait(undefined);
    return () => {
      delay.clear();
    };
  }, [event, delay]);
  return { delay, pending, wait };
}

function useGracePeriod({ event, onAdvance, onUndo }: Options, inbox: Inbox, delivery: Delivery) {
  const { delay, pending, wait } = useWaiting(event);
  function flush() {
    delay.flush();
    wait(undefined);
  }
  function undo() {
    const person = delay.clear();
    if (!person) return false;
    wait(undefined);
    onUndo(person.id);
    inbox.notices.show({ text: "已撤回，" + person.display_name + "不会收到" });
    return true;
  }
  function want(person: DiscoveryPerson, incomingId?: string) {
    if (person.kind === "review") return;
    if (incomingId) return compose(person, incomingId);
    const start = delay.start(person, (previous) => {
      wait(undefined);
      void delivery.send(previous);
    });
    if (!start) return;
    inbox.notices.clearResults();
    wait(person);
    onAdvance(person.id);
  }
  function compose(person: DiscoveryPerson, incomingId?: string) {
    if (person.kind === "review") return;
    if (incomingId) flush();
    const target = { person, advance: true };
    inbox.panels.show(
      incomingId ? { ...target, mode: "confirm", id: incomingId } : { ...target, mode: "compose" },
    );
  }
  return { pending, flush, undo, want, compose };
}

function confirmExchange(options: Options, inbox: Inbox, { person, advance }: Target, id: string) {
  const { event, onAdvance, onChanged } = options;
  const { panels, notices } = inbox;
  function accept() {
    panels.dismiss();
    onChanged();
    if (advance) onAdvance(person.id);
    markInterest(event, person, notices.show);
    notices.show(connected(person.display_name, id));
  }
  return (
    <ExchangeConfirmation
      key={id}
      id={id}
      source={swipeSource(event, person)}
      onCancel={panels.dismiss}
      onExpired={() => {
        panels.dismiss();
        options.onExpired(person.id);
      }}
      onAccepted={accept}
    />
  );
}

function activePanel(
  options: Options,
  inbox: Inbox,
  delivery: Delivery,
  grace: ReturnType<typeof useGracePeriod>,
) {
  const { panels, notices } = inbox;
  const { current: panel, dismiss: close } = panels;
  if (!panel || (grace.pending && panel.mode !== "compose")) return null;
  if (panel.mode === "confirm") return confirmExchange(options, inbox, panel, panel.id);
  const { event, onChanged } = options;
  const { person } = panel;
  const finish = (receipt?: Receipt) => {
    close();
    if (receipt) return delivery.finish(panel, receipt, true);
    onChanged();
    notices.show({ text: "已给" + person.display_name + "补了一句话。" });
  };
  return (
    <ComposeWindow
      key={person.id}
      panel={panel}
      event={event}
      close={close}
      onExpired={() => {
        close();
        options.onExpired(person.id);
      }}
      finish={finish}
      grace={grace}
    />
  );
}

export function useSwipeRequests(options: Options) {
  const inbox = useInbox(options.event);
  const delivery = useDelivery(options, inbox);
  const grace = useGracePeriod(options, inbox, delivery);
  const { pending, undo } = grace;
  const { panels, notices } = inbox;
  const panel = activePanel(options, inbox, delivery, grace);
  const overlay =
    panel ||
    (pending ? (
      <WithdrawNotice key={pending.id} person={pending} undo={undo} />
    ) : notices.current ? (
      <RequestNotice notice={notices.current} dismiss={notices.dismiss} open={panels.show} />
    ) : (
      delivery.sending && <SendingNotice />
    ));
  const interrupted = !!panels.current || !!notices.current?.problem;
  return { ...grace, overlay, busy: !!panel, sending: delivery.sending, interrupted };
}
