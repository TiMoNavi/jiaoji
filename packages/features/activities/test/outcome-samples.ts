import { createRequire } from "node:module";
import type * as ReactServer from "react-dom/server";
import type { MemberContext } from "../src/activity-types";

// 渲染与站点使用同一版 React，不假设依赖被提升到仓库顶层。
const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
export const { renderToStaticMarkup: render } = next("react-dom/server") as typeof ReactServer;

export const member: MemberContext = {
  eventId: "venue",
  code: "JKM234",
  timeZone: "Asia/Shanghai",
  ended: false,
  participant: true,
  onsite: false,
  organizer: false,
  items: [],
  onChange: async () => {},
};
export const base = { id: "east", title: "东厅", links: {}, version: 1, open: true };
export const at = "2031-03-16T01:04:00Z";
