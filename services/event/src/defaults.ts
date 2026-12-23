/**
 * 按活动类型套默认的活动档案（11 第 5.1 节）。主办方不用填它。
 */
import { BUILTIN_LENSES, EventProfile } from "@jiaoji/schema";
import type { EventKind, LensKind } from "@jiaoji/schema";

type Preset = {
  lens: LensKind;
  phases: [id: string, label: string, goal: string][];
  matchGoals: string[];
  facets: string[];
};

const PRESETS: Record<EventKind, Preset> = {
  hackathon: {
    lens: "hackathon",
    phases: [
      ["signup", "报名", "认识参赛者"],
      ["team", "组队", "找到角色互补的队友"],
      ["build", "开发", "技术求助与交流"],
      ["demo", "路演", "看项目、找合作"],
      ["after", "赛后", "长期合作"],
    ],
    matchGoals: ["角色互补", "技术求助"],
    facets: ["stack", "team"],
  },
  academic: {
    lens: "academic",
    phases: [
      ["pre", "会前", "找到同方向的人"],
      ["session", "分会场", "围绕报告交流"],
      ["break", "茶歇", "短时间认识合作者"],
      ["dinner", "晚宴", "深入交流"],
    ],
    matchGoals: ["同方向交流", "方法互补", "找合作者"],
    facets: ["research", "publications"],
  },
  casual: {
    lens: "casual",
    phases: [
      ["checkin", "签到", "先认识一两个人"],
      ["icebreak", "破冰", "找到共同话题"],
      ["group", "分组", "和合得来的人一组"],
      ["free", "自由交流", "聊得来"],
    ],
    matchGoals: ["共同兴趣", "聊得来"],
    facets: ["interests"],
  },
  forum: {
    lens: "pro",
    phases: [
      ["talk", "主题演讲", "找到关心同一问题的人"],
      ["panel", "圆桌", "交换观点"],
      ["expo", "展区", "业务合作与招聘"],
    ],
    matchGoals: ["业务合作", "招聘", "投资"],
    facets: ["company", "resources"],
  },
  custom: {
    lens: "pro",
    phases: [
      ["pre", "活动前", "提前认识想见的人"],
      ["during", "活动中", "当面交流"],
      ["after", "活动后", "保持联系"],
    ],
    matchGoals: ["认识想认识的人"],
    facets: [],
  },
};

const DEFAULT_SIZE = 200;

export function buildEventProfile(input: {
  kind: EventKind;
  audience: string;
  capacity: number | null;
  version: number;
}): EventProfile {
  const preset = PRESETS[input.kind];
  return EventProfile.parse({
    kind: input.kind,
    audience: input.audience,
    size: input.capacity ?? DEFAULT_SIZE,
    phases: preset.phases.map(([id, label, goal]) => ({ id, label, goal })),
    lens: BUILTIN_LENSES[preset.lens],
    match_goals: preset.matchGoals,
    facets: preset.facets,
    contact_defaults: { wechat_id: "connected" },
    version: input.version,
  });
}
