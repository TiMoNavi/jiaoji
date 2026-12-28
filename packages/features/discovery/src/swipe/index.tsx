"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { reactTo } from "../discover/requests";
import type { Receipt } from "../person-access";
import { applicationPanel, connected, sent, type Notice, type Panel } from "./result";
import { swipeSource } from "./requests";
import { ComposeWindow } from "./compose";
import { RequestNotice } from "./notices";

type Options = {
  event: string;
  onChanged: () => void;
  onAdvance: (id: string) => void;
  onExpired: (id: string) => void;
};

function useDeparture(options: Options) {
  const [leaving, leave] = useState<string>();
  const finish = useEffectEvent((id: string) => {
    options.onAdvance(id);
    options.onChanged();
    leave(undefined);
  });
  // 仅回执成功后播放滑走动画。这里没有任何发送操作。
  useEffect(() => {
    if (!leaving) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => finish(leaving), reduced ? 0 : 230);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return { leaving, leave };
}

function useResult(options: Options) {
  const [notice, show] = useState<Notice>();
  const dismiss = useCallback(() => show(undefined), []);
  const { leaving, leave } = useDeparture(options);
  function accept(id: string, name: string, grantId: string) {
    show(connected(name, grantId));
    leave(id);
  }
  function finish(person: DiscoveryPerson, receipt?: Receipt) {
    if (!receipt) {
      options.onChanged();
      return show({
        text: "已给" + person.display_name + "补了一句话。",
        href: "/inbox?tab=outgoing",
      });
    }
    show(sent(person, receipt));
    if (receipt.status === "incoming") return options.onChanged();
    leave(person.id);
    if (receipt.status !== "pending" || receipt.already_sent) return;
    void reactTo(options.event, person, "interested").catch(() =>
      show({
        text: "申请已发送，兴趣未能记下，请刷新推荐。",
        href: receipt.href,
        problem: true,
      }),
    );
  }
  return { notice, dismiss, leaving, finish, accept };
}

export function useSwipeRequests(options: Options) {
  const [panel, open] = useState<Panel>();
  const result = useResult(options);
  const busy = !!panel || !!result.leaving;
  function want(person: DiscoveryPerson) {
    if (busy || document.hidden) return;
    result.dismiss();
    open(applicationPanel(person));
  }
  const close = () => open(undefined);
  const overlay = panel ? (
    <ComposeWindow
      key={panel.person.id}
      source={swipeSource(options.event, panel.person)}
      appendId={panel.appendId}
      close={close}
      onExpired={() => options.onExpired(panel.person.id)}
      finish={(receipt) => {
        close();
        result.finish(panel.person, receipt);
      }}
    />
  ) : (
    result.notice && <RequestNotice notice={result.notice} dismiss={result.dismiss} open={open} />
  );
  return { want, busy, overlay, accept: result.accept, leaving: result.leaving };
}
