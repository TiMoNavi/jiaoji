import type { DiscoveryPerson } from "@jiaoji/schema";
import type { Receipt } from "../person-access";

export type Panel = { person: DiscoveryPerson; appendId?: string };

export type Notice = {
  text: string;
  action?: { label: string; panel: Panel };
  href?: string;
  problem?: boolean;
};

export function applicationPanel(person: DiscoveryPerson): Panel | undefined {
  if (person.kind === "review") return;
  return { person };
}

export function sent(person: DiscoveryPerson, receipt: Receipt): Notice {
  const name = person.display_name;
  if (receipt.status === "accepted") return connected(name, receipt.id);
  if (receipt.already_sent || receipt.status !== "pending")
    return { text: receipt.text, href: receipt.href };
  return {
    text: "已向" + name + "发送申请。",
    href: receipt.href,
    action: { label: "补一句", panel: { person, appendId: receipt.id } },
  };
}

export function connected(name: string, id: string): Notice {
  return {
    text: "你和" + name + "已是好友。",
    href: "/inbox?tab=contacts&grant_id=" + id,
  };
}

export function interestFailed(current: Notice | undefined, grantId: string): Notice | undefined {
  if (current?.action?.panel.appendId !== grantId) return current;
  return { ...current, text: "申请已发送，兴趣未能记下，请刷新推荐。", problem: true };
}
