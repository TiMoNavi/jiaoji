import { useEffect, useReducer, useState, type RefObject } from "react";
import type { PublicEvent, RosterMethod, RosterOverview } from "@jiaoji/schema";
import { api, errorText } from "@jiaoji/api-client";
import { rememberRosterLink } from "./invite-route";

type Lookup = Pick<RosterOverview, "admits" | "methods"> & { event_id: string };
function usable(found: Lookup, token: string) {
  const methods = found.methods.filter((item) => item !== "link" || token);
  const method = token && methods.includes("link") ? "link" : (methods[0] ?? "phone");
  return {
    ...found,
    methods,
    method,
    personalLinkOnly: found.methods.includes("link") && !methods.length,
  };
}

function useLookup({ code, viewer, status }: PublicEvent) {
  const [token, setToken] = useState("");
  const [lookup, setLookup] = useState<ReturnType<typeof usable> | null>(null);
  const [failure, setFailure] = useState("");
  const [version, retry] = useReducer((count: number) => count + 1, 0);
  const allowed =
    status !== "cancelled" &&
    status !== "draft" &&
    !!viewer &&
    viewer.role !== "organizer" &&
    viewer.state !== "removed";
  useEffect(() => {
    const link = rememberRosterLink(code);
    setToken(link);
    setLookup(null);
    setFailure("");
    if (!allowed) return;
    let active = true;
    api<Lookup>(
      `/roster/lookup?code=${encodeURIComponent(code)}`,
      "GET",
      undefined,
      AbortSignal.timeout(15000),
    ).then(
      (result) => {
        if (active) setLookup(usable(result, link));
      },
      (error) => {
        if (active) setFailure(errorText(error));
      },
    );
    return () => {
      active = false;
    };
  }, [code, allowed, version]);
  return { token, lookup, failure, retry };
}

export function useRosterLookup(event: PublicEvent, dialog: RefObject<HTMLDialogElement | null>) {
  const { lookup, ...state } = useLookup(event);
  const [selected, setMethod] = useState<RosterMethod>();
  // 弹窗随核验方式一起挂载，在请求回调里调用 showModal 时还拿不到节点。
  useEffect(() => {
    if (!lookup?.methods.length || !dialog.current) return;
    const url = new URL(window.location.href);
    const returned = event.join_policy === "roster" && url.searchParams.has("join");
    if (returned) {
      url.searchParams.delete("join");
      window.history.replaceState(window.history.state, "", url);
    }
    if ((returned || lookup.method === "link") && !dialog.current.open) dialog.current.showModal();
  }, [lookup, dialog, event.join_policy]);
  return {
    ...state,
    methods: lookup?.methods ?? [],
    method: selected ?? lookup?.method ?? "phone",
    setMethod,
    admits: lookup?.admits,
    eventId: lookup?.event_id,
    personalLinkOnly: lookup?.personalLinkOnly,
    loaded: !!lookup,
  };
}
