import { readInbox, type InboxData } from "@jiaoji/web-kit/contacts";
import { inViewport } from "@jiaoji/web-kit/lib/visible-review";
import { validId, type Tab } from "./route";
import { resolveInbox, type Row } from "./rows";

function peer(row: Row, tab: Tab) {
  return row.contact?.user_id ?? (tab === "incoming" ? row.item?.requesterId : row.item?.targetId);
}

// 不让跨活动、换人、反方向或重复记录继承上一条的核对结果。
export function exposureKey(row: Row, tab: Tab) {
  const { item, contact } = row;
  return JSON.stringify([
    tab,
    row.id,
    row.state,
    item?.status,
    item?.event_id,
    item?.requesterId,
    item?.targetId,
    item?.message,
    contact?.grant_id,
    contact?.user_id,
    contact?.channels,
  ]);
}

export function matchesExposure(row: Row, tab: Tab, data: InboxData) {
  const current = resolveInbox(data, { eventId: row.item?.event_id }, tab).rows.find(
    (candidate) => candidate.id === row.id,
  );
  return !!current && exposureKey(current, tab) === exposureKey(row, tab);
}

export async function recheckExposure(row: Row, tab: Tab, signal: AbortSignal) {
  const id = peer(row, tab);
  if (!validId(id)) return false;
  const data = await readInbox(signal, id);
  signal.throwIfAborted();
  return matchesExposure(row, tab, data);
}

type Exposure = {
  initial: boolean;
  check: (signal: AbortSignal) => Promise<boolean>;
  show: (allowed?: boolean) => void;
};

// 首屏直接使用本次整批读取。折叠详情或滚出视野后再展示时只复核这一项。
export function watchExposure(node: HTMLElement, { initial, check, show }: Exposure) {
  let first = initial && inViewport(node);
  let visible = false;
  let active = true;
  let current: AbortController | undefined;
  function change(intersecting: boolean) {
    if (!active) return;
    const immediate = first;
    first = false;
    if (visible === intersecting) return;
    visible = intersecting;
    current?.abort();
    if (!visible) {
      node.style.minHeight = node.offsetHeight + "px";
      show();
      return;
    }
    if (immediate) return show(true);
    const operation = (current = new AbortController());
    void check(operation.signal)
      .catch(() => false)
      .then((allowed) => {
        if (!operation.signal.aborted) show(allowed);
      });
  }
  const stop = observeViewport(node, change);
  return () => {
    active = false;
    current?.abort();
    stop();
  };
}

export function observeViewport(node: HTMLElement, change: (shown: boolean) => void) {
  if (typeof IntersectionObserver !== "undefined") {
    const observer = new IntersectionObserver((events) => {
      for (const entry of events) change(entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }
  const update = () => change(inViewport(node));
  update();
  window.addEventListener("resize", update);
  document.addEventListener("scroll", update, true);
  return () => {
    window.removeEventListener("resize", update);
    document.removeEventListener("scroll", update, true);
  };
}
