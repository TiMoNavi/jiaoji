import { SAMPLE_EVENT_ID, amberProfile, casualProfile, hackathonDevProfile } from "@jiaoji/mocks";
import { thinProfile } from "@jiaoji/blocks";
import {
  ProfileData,
  type ProfileDataInput,
  type TemplateId,
  type ViewerKind,
} from "@jiaoji/schema";
import { filterProfile } from "@jiaoji/policy";

export const SAMPLES: Record<string, { label: string; data: ProfileDataInput }> = {
  amber: { label: "Amber（职业，信息最全）", data: amberProfile },
  hackathon: { label: "小舟（黑客松）", data: hackathonDevProfile },
  casual: { label: "休闲局", data: casualProfile },
  thin: { label: "很少信息（3 条事实）", data: thinProfile },
};

export const VIEWS: ViewerKind[] = ["anyone", "member", "event", "owner"];
export const VIEW_LABEL: Record<string, string> = {
  anyone: "访客",
  member: "登录用户",
  event: "本场成员",
  owner: "本人",
};
export const TEMPLATES: TemplateId[] = ["manual", "card"];

/** 开发页的裁剪：和正式页走同一个 filterProfile；本场成员视为同场活动 */
export function viewOf(mock: string, view: string): ProfileData | null {
  const sample = SAMPLES[mock];
  if (!sample) return null;
  const parsed = ProfileData.parse(sample.data);
  // 本场成员 = 通过这场活动入口访问、且同场：必须带 eventId，否则按登录用户处理
  return filterProfile(
    parsed,
    { kind: view as ViewerKind, eventId: SAMPLE_EVENT_ID },
    { ownerAgeBand: "adult", sharedEvent: true },
  );
}
