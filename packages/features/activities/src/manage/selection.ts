import type { ActivityView } from "@jiaoji/schema";
import { useEffect, useState } from "react";

const prefix = "#event-activity-";
const list = "#event-activities";

export function selectedModule(items: ActivityView[] | null, hash: string) {
  const linked = hash.startsWith(prefix);
  const id = linked ? hash.slice(prefix.length).toLowerCase() : "";
  const current = id ? items?.find((item) => item.id.toLowerCase() === id) : undefined;
  const missingAnchor = linked && items !== null && !current ? hash.slice(1) : undefined;
  return { current, missingAnchor };
}

function show(id: string) {
  const element = document.getElementById(id);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "start" });
}

export function useSelection(items: ActivityView[] | null) {
  const [hash, setHash] = useState("");
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  const { current, missingAnchor } = selectedModule(items, hash);
  const target = current ? prefix + current.id : hash === list ? list : "";
  useEffect(() => {
    // 外层管理页也按原链接定位。失效时提示沿用该锚点，两边都落在列表顶部。
    const anchor = missingAnchor ?? target.slice(1);
    if (!anchor) return;
    const frame = requestAnimationFrame(() => show(anchor));
    return () => cancelAnimationFrame(frame);
  }, [target, missingAnchor]);
  function select(id: string) {
    // 保存时如果已切到别栏，旧请求不能把人带回现场。
    if (window.location.hash !== hash) return;
    const next = id ? prefix + id : list;
    if (next === hash) show(next.slice(1));
    else window.location.hash = next;
  }
  return { current, select, missingAnchor };
}
