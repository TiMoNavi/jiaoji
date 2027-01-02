/** 仅在本人主动制作或编辑画像时使用。邀请、报名和注册不进入这套问答。 */
export const PROFILE_STEPS = [
  "welcome",
  "roles",
  "skills",
  "interests",
  "materials",
  "contacts",
] as const;
type StepKey = (typeof PROFILE_STEPS)[number];

/** 每一屏的版式（product.css 按 data-step 排版，沿用原型的编号）和小云停在哪、多大。让视线跟着它走。 */
export const LAYOUT: Record<
  StepKey,
  { layout: number; cloud: { left: string; top: string; width: number } }
> = {
  welcome: { layout: 0, cloud: { left: "50%", top: "24%", width: 190 } },
  roles: { layout: 1, cloud: { left: "15%", top: "13%", width: 86 } },
  skills: { layout: 2, cloud: { left: "84%", top: "13%", width: 86 } },
  interests: { layout: 3, cloud: { left: "15%", top: "13%", width: 86 } },
  materials: { layout: 5, cloud: { left: "84%", top: "13%", width: 86 } },
  contacts: { layout: 6, cloud: { left: "16%", top: "13%", width: 86 } },
};
