/**
 * 示例活动：一场 AI 硬件黑客松（虚构）。EventRead.context 的桩固定返回它。
 * 画像相关任务在 30 完成之前都靠它运行。
 */
import type { EventContext, EventRead, LensKind } from "@jiaoji/schema";
import { BUILTIN_LENSES, EventContext as EventContextSchema } from "@jiaoji/schema";

export const SAMPLE_EVENT_ID = "6f1c9a52-3c1e-4c55-9a51-2f0d7c8e1a01";
export const SAMPLE_EVENT_CODE = "HZ7K2Q";

export const sampleHackathon: EventContext = EventContextSchema.parse({
  id: SAMPLE_EVENT_ID,
  title: "杭州 AI 硬件黑客松（示例）",
  description:
    "48 小时，把一个 AI 点子做成能摸得到的硬件原型。适合独立开发者、硬件工程师、设计师和产品同学，约 200 人。",
  code: SAMPLE_EVENT_CODE,
  starts_at: "2027-01-09T09:00:00+08:00",
  ends_at: "2027-01-11T18:00:00+08:00",
  current_phase: "pre",
  profile: {
    kind: "hackathon",
    audience: "高校学生和独立开发者，约 200 人",
    size: 200,
    phases: [
      { id: "pre", label: "赛前", goal: "组队", until: "2027-01-10T09:00:00+08:00" },
      { id: "build", label: "开发中", goal: "求助 / 技术交流" },
      { id: "demo", label: "路演", goal: "看项目 / 找合作" },
      { id: "after", label: "赛后", goal: "长期合作" },
    ],
    lens: BUILTIN_LENSES.hackathon,
    match_goals: ["组队互补", "技术求助", "评委与导师"],
    facets: ["stack", "team"],
    contact_defaults: { wechat_id: "connected" },
    version: 1,
  },
});

/**
 * EventRead 的桩：不管传入哪个活动 ID，都返回示例黑客松（ID 替换为传入值）。
 * 成员校验一律通过。
 */
export function createEventReadStub(event: EventContext = sampleHackathon): EventRead {
  return {
    async context(eventId: string) {
      return { ...event, id: eventId };
    },
    async isMember() {
      return true;
    },
    async lensOf(): Promise<LensKind> {
      return event.profile.lens.lens;
    },
  };
}
