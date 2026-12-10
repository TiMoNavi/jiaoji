/**
 * 短样例 · 黑客松（虚构人物）。大三学生、独立开发者，第一次参加黑客松，想找硬件队友。
 * 内容很少时的作品驱动页面：bento 模板。链接都指向 example.com。
 */
import type { FactInput, ProfileDataInput } from "@jiaoji/schema";
import { SAMPLE_EVENT_ID } from "../events/hackathon";
import { mockBlockId, mockFactId } from "../ids";

const F = (n: number) => mockFactId("Hack2", n);
const B = (n: number) => mockBlockId("Hck", n);
const interview = (turn: number) => ({ kind: "interview" as const, turn });

const facts: FactInput[] = [
  {
    id: F(0),
    role: "identity",
    block: "cover",
    text: "爱做小工具的大三学生，想把软件点子装进硬件里",
    data: { headline: "爱做小工具的大三学生，想把软件点子装进硬件里" },
    source: interview(1),
    status: "confirmed",
  },
  {
    id: F(1),
    role: "now",
    block: "about",
    text: "在读计算机大三，课余写开源小工具",
    data: {
      kind: "now",
      position: "计算机专业大三 · 独立开发者",
      paragraphs: ["课余写开源小工具，第一次参加黑客松。"],
    },
    source: interview(2),
    status: "confirmed",
  },
  {
    id: F(2),
    role: "evidence",
    block: "projects",
    text: "剪贴板历史小工具（个人开源项目，已发布）",
    data: {
      title: "剪贴板历史小工具",
      note: "跨平台剪贴板历史，支持搜索和固定",
      href: "https://example.com/clipboard-tool",
      stack: ["Rust", "Tauri"],
      contribution: "individual",
      stage: "launched",
    },
    source: { kind: "link", url: "https://example.com/clipboard-tool" },
    status: "confirmed",
  },
  {
    id: F(3),
    role: "evidence",
    block: "projects",
    text: "宿舍温湿度记录器（个人项目，原型）",
    data: {
      title: "宿舍温湿度记录器",
      note: "传感器数据上传到网页看板",
      stack: ["Python", "MQTT"],
      contribution: "individual",
      stage: "prototype",
    },
    source: interview(4),
    status: "confirmed",
  },
  {
    id: F(4),
    role: "offer",
    block: "offers",
    text: "能负责桌面端和后端：Rust、Python、数据看板",
    data: {
      title: "能负责桌面端和后端",
      description: "Rust、Python、数据看板",
      backedBy: [F(2), F(3)],
    },
    source: interview(5),
    status: "confirmed",
  },
  {
    id: F(5),
    role: "seek",
    block: "seeking",
    text: "找一位懂 ESP32 的硬件队友，周六前组好队",
    data: {
      title: "找一位懂 ESP32 的硬件队友",
      detail: "周六前组好队",
      phase: "pre",
      status: "open",
    },
    audience: "event",
    eventId: SAMPLE_EVENT_ID,
    source: interview(6),
    status: "confirmed",
  },
  {
    id: F(6),
    role: "link",
    block: "links",
    text: "代码主页",
    data: { title: "代码主页", href: "https://example.com/hack-dev", platform: "github" },
    source: { kind: "link", url: "https://example.com/hack-dev" },
    status: "confirmed",
  },
];

export const hackathonDevProfile: ProfileDataInput = {
  schemaVersion: 2,
  owner: { handle: "xiaozhou-3m8p", displayName: "小舟（示例）" },
  scope: `event:${SAMPLE_EVENT_ID}`,
  lens: "hackathon",
  layout: {
    template: "bento",
    blocks: [
      { id: B(0), type: "cover", variant: "compact", factIds: [F(0)] },
      { id: B(1), type: "about", factIds: [F(1)] },
      { id: B(2), type: "seeking", title: "本场想找", factIds: [F(5)] },
      { id: B(3), type: "projects", title: "做过的东西", factIds: [F(2), F(3)] },
      { id: B(4), type: "offers", title: "我能负责的部分", factIds: [F(4)] },
      { id: B(5), type: "links", variant: "icons", factIds: [F(6)] },
      { id: B(6), type: "contact", variant: "button", props: { topics: ["组队", "ESP32"] } },
    ],
  },
  facts,
};
