import {
  matchCardText,
  type ImageRef,
  type PersonBrief,
  type ProfileCandidate,
  type ProfileData,
} from "@jiaoji/schema";
import { authorized } from "../evidence/authorization";

// 简卡沿用原有 page.owner.avatar 路径，绝不携带整页事实或栏目属性。
export function photoForBrief(name: string, avatar?: ImageRef): Pick<PersonBrief, "page"> {
  if (!avatar?.src) return {};
  const page: ProfileData = {
    schemaVersion: 2,
    scope: "global",
    owner: { displayName: name, avatar },
    layout: {
      template: "manual",
      theme: { name: "default", accent: "#5b3df5", cover: "grid" },
      blocks: [],
    },
    facts: [],
    meta: { view: "event" },
  };
  return { page };
}

// 简卡还会作为工具结果返回模型，不能把人能看的全部简介当成可引用内容。
export function approvedIntro(profile?: ProfileCandidate) {
  if (!profile) return "";
  const { quotable } = authorized(profile);
  const cover = quotable.find((f) => f.block === "cover");
  const identity = quotable.find(
    (f) => f.block === "about" && ["identity", "now"].includes(f.role),
  );
  const line = matchCardText((cover ?? identity)?.text);
  return line.length <= 120 ? line : "";
}
