/**
 * “很少信息”样例：只有 3 条事实。用来验证 card 模板在内容很少时也好看、不出现空模块（任务 20 验收）。
 * 纯虚构的人物。
 */
import type { ProfileDataInput } from "@jiaoji/schema";

/** 事实 ID 格式：f_ + 8 位 base58 */
const fid = (n: number) => `f_ThinFct${n + 1}`;
/** 积木 ID 格式：b_ + 6 位 base58（不含 0 O I l） */
const bid = (n: number) => `b_Thin2${"ABCDEFGH"[n]}`;

export const thinProfile: ProfileDataInput = {
  schemaVersion: 2,
  owner: { handle: "linzhi-0001", displayName: "林芝（示例）" },
  scope: "global",
  lens: "casual",
  layout: {
    template: "card",
    theme: { name: "default", accent: "#6830db", cover: "gradient" },
    blocks: [
      { id: bid(1), type: "cover", factIds: [fid(1)], props: { style: "gradient" } },
      { id: bid(2), type: "offers", factIds: [fid(2)] },
      { id: bid(3), type: "links", factIds: [fid(3)], variant: "icons" },
      { id: bid(4), type: "contact", props: {} },
    ],
  },
  facts: [
    {
      id: fid(1),
      role: "identity",
      block: "cover",
      text: "做小众桌游的设计师",
      data: { headline: "做小众桌游的设计师，最近在试合作类的规则" },
      source: { kind: "interview", turn: 2 },
      status: "confirmed",
    },
    {
      id: fid(2),
      role: "offer",
      block: "offers",
      text: "可以陪你试玩并给规则提意见",
      data: { title: "陪你试玩新桌游，并给规则提意见", backedBy: [] },
      source: { kind: "interview", turn: 4 },
      status: "confirmed",
    },
    {
      id: fid(3),
      role: "link",
      block: "links",
      text: "作品集",
      data: { title: "作品集", href: "https://example.com/linzhi", platform: "web" },
      source: { kind: "link", url: "https://example.com/linzhi" },
      status: "confirmed",
    },
  ],
};
