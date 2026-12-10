/**
 * 短样例 · 休闲局（虚构人物）。产品运营，周末玩飞盘、做手冲、在读科幻。
 * 以兴趣为主的单屏名片：card 模板。链接都指向 example.com，照片为示意。
 */
import type { FactInput, ProfileDataInput } from "@jiaoji/schema";
import { SAMPLE_EVENT_ID } from "../events/hackathon";
import { mockBlockId, mockFactId } from "../ids";

const F = (n: number) => mockFactId("Casu2", n);
const B = (n: number) => mockBlockId("Cas", n);
const interview = (turn: number) => ({ kind: "interview" as const, turn });

const facts: FactInput[] = [
  {
    id: F(0),
    role: "identity",
    block: "cover",
    text: "白天做产品运营，周末在飞盘场和咖啡馆之间切换",
    data: { headline: "白天做产品运营，周末在飞盘场和咖啡馆之间切换" },
    source: interview(1),
    status: "confirmed",
  },
  {
    id: F(1),
    role: "interest",
    block: "interests",
    text: "飞盘：每周六下午在江边场地，新手友好",
    data: {
      title: "飞盘",
      note: "每周六下午",
      description: "江边场地，新手友好，可以借你一张盘。",
      icon: "disc",
    },
    source: interview(2),
    status: "confirmed",
  },
  {
    id: F(2),
    role: "interest",
    block: "interests",
    text: "手冲咖啡：在练浅烘豆子，收集城市里的小咖啡馆",
    data: {
      title: "手冲咖啡",
      note: "浅烘爱好者",
      description: "在练浅烘豆子，收集城市里的小咖啡馆。",
      icon: "coffee",
      links: [{ title: "我的咖啡馆地图", href: "https://example.com/coffee-map", platform: "map" }],
    },
    source: interview(3),
    status: "confirmed",
  },
  {
    id: F(3),
    role: "interest",
    block: "interests",
    text: "科幻小说：最近在读刘慈欣和特德·姜",
    data: {
      title: "科幻小说",
      note: "最近在读",
      description: "刘慈欣和特德·姜，欢迎推荐短篇。",
      icon: "book",
      links: [{ title: "书单", href: "https://example.com/scifi-list", platform: "douban" }],
    },
    source: interview(4),
    status: "confirmed",
  },
  {
    id: F(4),
    role: "interest",
    block: "gallery",
    text: "照片：飞盘场上的周末（示意）",
    data: {
      image: { src: "/mock-media/casual/frisbee.webp", alt: "飞盘场（示意图）" },
      caption: "周末的飞盘场",
    },
    aiUse: ["build"],
    source: { kind: "photo", materialId: "c4e5f6a7-2b3c-4d5e-9f60-7a8b9c0d1e2f" },
    status: "confirmed",
  },
  {
    id: F(5),
    role: "seek",
    block: "seeking",
    text: "想认识一起周末打飞盘或探店的朋友",
    data: { title: "想认识一起周末打飞盘或探店的朋友", status: "open" },
    audience: "event",
    eventId: SAMPLE_EVENT_ID,
    source: interview(5),
    status: "confirmed",
  },
  {
    id: F(6),
    role: "now",
    block: "about",
    text: "现在在一家生活方式 App 做产品运营",
    data: { kind: "now", position: "生活方式 App · 产品运营" },
    // 示例：工作信息只给登录用户看
    audience: "members",
    source: interview(6),
    status: "confirmed",
  },
];

export const casualProfile: ProfileDataInput = {
  schemaVersion: 2,
  owner: { handle: "ali-9w4n", displayName: "阿梨（示例）" },
  scope: "global",
  lens: "casual",
  layout: {
    template: "card",
    blocks: [
      { id: B(0), type: "cover", variant: "compact", factIds: [F(0)] },
      { id: B(1), type: "interests", title: "最近在玩", factIds: [F(1), F(2), F(3)] },
      { id: B(2), type: "seeking", title: "今天想认识", factIds: [F(5)] },
      { id: B(3), type: "gallery", variant: "grid", factIds: [F(4)] },
      { id: B(4), type: "about", factIds: [F(6)] },
      { id: B(5), type: "contact", variant: "button" },
    ],
  },
  facts,
};
