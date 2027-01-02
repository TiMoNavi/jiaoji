import {
  blockDefinition,
  windowDigest,
  WindowApproval,
  type ActivityView,
  type ExternalKind,
  type WindowPermission,
} from "@jiaoji/schema";
import type { Display } from "../module-view";

export type WindowActivity = Extract<ActivityView, { kind: ExternalKind }>;
export const labels: Record<WindowPermission, string> = {
  "event.title": "读取本场活动名称",
  "event.time": "读取本场起止时间",
  "event.phase": "读取本场当前步骤的名称",
  "self.nickname": "本人同意后读取本人的昵称",
  "self.avatar": "本人同意后读取本人的头像缩略图",
  "records.read": "读取本人在本窗口提交的内容",
  "records.write": "本人核对并确认后，提交或撤回本人在这里的记录",
  "notify.request": "请求在主办方确认开放时发送本场站内提醒",
  theme: "使用交集的颜色、字体和尺寸",
};

export function approved(activity: WindowActivity, approval: unknown) {
  const def = blockDefinition(activity.kind);
  const parsed = WindowApproval.safeParse(approval);
  return (
    !!def.external &&
    parsed.success &&
    parsed.data.version === def.version &&
    parsed.data.digest === windowDigest(activity.kind)
  );
}

export function permissionsOf(item: WindowActivity) {
  return blockDefinition(item.kind).external?.permissions ?? [];
}

export default {
  brief(item) {
    if (item.open && item.data.unavailable) return "这版窗口暂时用不了";
    if (approved(item, item.data.window)) return "外部窗口已开放";
    return approved(item, item.config.window_approval) ? "已核准本版权限" : "请先核对本版权限";
  },
} satisfies Display<WindowActivity>;
