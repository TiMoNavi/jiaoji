import type { MemberEntry } from "../../entries";
export default {
  poster: true,
  // 未入队会限制团队交件，已公开作品仍可按本场查看权限阅读。
  viewPosterWhenBlocked: true,
  report: { kind: "project", label: "作品" },
} satisfies MemberEntry;
