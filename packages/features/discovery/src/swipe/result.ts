import type { DiscoveryPerson } from "@jiaoji/schema";
import type { Receipt } from "../person-access";
import { ApiFailure } from "@jiaoji/api-client";
import { requestProblem, resendLimitReached } from "./requests";

export type Target = { person: DiscoveryPerson; advance: boolean };
export type Panel = Target & ({ mode: "compose" } | { mode: "append" | "confirm"; id: string });

export type Notice = {
  text: string;
  action?: { label: string; panel: Panel };
  href?: string;
  problem?: boolean;
};

export function sent(person: DiscoveryPerson, receipt: Receipt, withMessage: boolean): Notice {
  const name = person.display_name;
  if (receipt.status === "accepted") return connected(name, receipt.id);
  if (receipt.already_sent) return { text: "已经给" + name + "发过请求。", href: receipt.href };
  if (withMessage) return { text: "已告诉" + name + "，并附上了你的话。", href: receipt.href };
  return {
    text: "已告诉" + name + "，TA 同意后会通知你",
    action: { label: "补一句", panel: { mode: "append", person, id: receipt.id, advance: false } },
  };
}

export function connected(name: string, id: string): Notice {
  return {
    text: "你和" + name + "认识了",
    href: "/inbox?tab=contacts&grant_id=" + id,
  };
}

export function failed(person: DiscoveryPerson, error: unknown): Notice {
  const notice = { text: requestProblem(error, true), problem: true };
  if (resendLimitReached(error)) return notice;
  if (error instanceof ApiFailure && error.code === "rate_limited") {
    return {
      ...notice,
      action: { label: "附一句话", panel: { mode: "compose", person, advance: false } },
    };
  }
  return { ...notice, href: "/inbox?tab=outgoing" };
}
