/**
 * 进场的每一屏。已登录的人：欢迎、身份、技能、兴趣、材料、联系方式（昵称注册时填过）。
 * 第一次来的人把注册并进同一条流程：多问称呼，最后确认协议时才真正注册，不再单独走一遍注册页。
 */
type StepKey =
  | "welcome"
  | "invite"
  | "roles"
  | "skills"
  | "interests"
  | "name"
  | "materials"
  | "contacts"
  | "agree";
const MEMBER_FLOW: StepKey[] = ["welcome", "roles", "skills", "interests", "materials", "contacts"];
const NEW_FLOW: StepKey[] = [
  "welcome",
  "roles",
  "skills",
  "interests",
  "name",
  "materials",
  "contacts",
  "agree",
];
/** 手上还没有活动、链接里也没带邀请码的人，欢迎页后多一步“活动邀请码”（可以跳过，只做画像） */
const withInvite = (flow: StepKey[]): StepKey[] => [flow[0]!, "invite", ...flow.slice(1)];

/** 每一屏的版式（product.css 按 data-step 排版，沿用原型的编号）和小云停在哪、多大。让视线跟着它走。 */
export const LAYOUT: Record<
  StepKey,
  { layout: number; cloud: { left: string; top: string; width: number } }
> = {
  welcome: { layout: 0, cloud: { left: "50%", top: "24%", width: 190 } },
  invite: { layout: 4, cloud: { left: "50%", top: "28%", width: 118 } },
  roles: { layout: 1, cloud: { left: "15%", top: "13%", width: 86 } },
  skills: { layout: 2, cloud: { left: "84%", top: "13%", width: 86 } },
  interests: { layout: 3, cloud: { left: "15%", top: "13%", width: 86 } },
  name: { layout: 4, cloud: { left: "50%", top: "28%", width: 118 } },
  materials: { layout: 5, cloud: { left: "84%", top: "13%", width: 86 } },
  contacts: { layout: 6, cloud: { left: "16%", top: "13%", width: 86 } },
  agree: { layout: 4, cloud: { left: "50%", top: "28%", width: 118 } },
};

export function screensFor(
  registering: boolean,
  alreadyJoining: boolean,
  askInvite: boolean | null,
) {
  const baseFlow = registering ? NEW_FLOW : MEMBER_FLOW;
  if (alreadyJoining) return ["welcome"] as StepKey[];
  return askInvite ? withInvite(baseFlow) : baseFlow;
}
