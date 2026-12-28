import { createContext } from "react";
import { Uuid } from "@jiaoji/schema";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { discoverLink, parseRoute } from "./discover/route";

/** 刷卡组件不依赖具体路由实现，应用层负责连续显示新旧画面。 */
export const FindNavigation = createContext<(path: string) => void>((path) =>
  location.assign(path),
);

const storageKey = "jiaoji-find-transfer";
const lifespan = 90_000;
type Transfer = {
  id: string;
  event: string;
  user: string;
  expires: number;
  question: string;
  back: string;
};

export function returnToCards(eventId: string, path?: string) {
  const fallback = discoverLink({ event: eventId, via: "discover" });
  if (!path?.startsWith("/discover?")) return fallback;
  const route = parseRoute(path.slice("/discover".length));
  return route?.event === eventId && route.via !== "history" ? discoverLink(route) : fallback;
}

/** 同标签页的一次性交接。仅把随机编号写入路由，不把用户输入写进浏览历史。 */
export function prepareFind(eventId: string, userId: string, query?: string, returnPath?: string) {
  if (!Uuid.safeParse(eventId).success || !Uuid.safeParse(userId).success)
    throw new Error("请重新进入本场活动，再去星球找人。");
  const url = "/find?event=" + eventId + "&via=discover";
  const question = hideContacts(query?.trim() ?? "");
  try {
    sessionStorage.removeItem(storageKey);
    if (!question && !returnPath) return url;
    const transfer: Transfer = {
      id: newRequestId(),
      event: eventId,
      user: userId,
      expires: Date.now() + lifespan,
      question,
      back: returnToCards(eventId, returnPath),
    };
    sessionStorage.setItem(storageKey, JSON.stringify(transfer));
    return url + "&transfer=" + transfer.id;
  } catch {
    if (question) throw new Error("浏览器无法临时保留这句话，请点搜索进入星球后再输入。");
    return url;
  }
}

/** 在确认当前账号、场次与推荐资格后调用，先删除记录再交给原有对话。 */
export function consumeFind(eventId: string, userId: string, id: string | null) {
  if (!id || !Uuid.safeParse(id).success) return null;
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const item = JSON.parse(raw) as Partial<Transfer>;
    const remaining = Number(item?.expires) - Date.now();
    if (!(remaining > 0 && remaining <= lifespan)) {
      sessionStorage.removeItem(storageKey);
      return null;
    }
    if (item.id !== id) return null;
    sessionStorage.removeItem(storageKey);
    if (item.event !== eventId || item.user !== userId || typeof item.question !== "string")
      return null;
    return {
      back: returnToCards(eventId, typeof item.back === "string" ? item.back : undefined),
      question: hideContacts(item.question.trim()),
    };
  } catch {
    return null;
  }
}
