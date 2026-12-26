/**
 * 按活动类型套默认的活动档案（11 第 5.1 节）。主办方不用填它。
 */
import { BUILTIN_LENSES, EventProfile } from "@jiaoji/schema";
import { phaseGuide } from "./guides";
import { placePhases } from "./phases/timing";
import type { EventTemplateId, EventKind, LensKind } from "@jiaoji/schema";

type Preset = {
  lens: LensKind;
  phases: [id: string, label: string, goal: string][];
  matchGoals: string[];
  facets: string[];
};

const PRESETS: Record<EventTemplateId, Preset> = {
  hackathon: {
    lens: "hackathon",
    phases: [
      ["signup", "报名", "认识参赛者"],
      ["team", "组队", "找到角色互补的队友"],
      ["build", "开发", "技术求助与交流"],
      ["demo", "路演", "看项目、找合作"],
      ["after", "回顾", "长期合作"],
    ],
    matchGoals: ["角色互补", "技术求助"],
    facets: ["stack", "team"],
  },
  academic: {
    lens: "academic",
    phases: [
      ["pre", "报名", "找到同方向的人"],
      ["checkin", "签到", "认识参加同一场报告的人"],
      ["session", "听会", "围绕报告交流"],
      ["break", "交流", "短时间认识合作者"],
      ["after", "回顾", "深入交流"],
    ],
    matchGoals: ["同方向交流", "方法互补", "找合作者"],
    facets: ["research", "publications"],
  },
  casual: {
    lens: "casual",
    phases: [
      ["checkin", "报名", "先认识一两个人"],
      ["icebreak", "破冰", "找到共同话题"],
      ["group", "玩", "和合得来的人一组"],
      ["free", "收尾", "聊得来"],
      ["after", "回顾", "保持联系"],
    ],
    matchGoals: ["共同兴趣", "聊得来"],
    facets: ["interests"],
  },
  forum: {
    lens: "pro",
    phases: [
      ["pre", "报名", "认识关注相同议题的人"],
      ["talk", "演讲", "找到关心同一问题的人"],
      ["panel", "圆桌", "交换观点"],
      ["expo", "展区", "业务合作与招聘"],
      ["after", "回顾", "跟进聊过的合作"],
    ],
    matchGoals: ["业务合作", "招聘", "投资"],
    facets: ["company", "resources"],
  },
  academy: {
    lens: "pro",
    phases: [
      ["pre", "报名", "认识同学"],
      ["checkin", "报到", "找到同组同学"],
      ["during", "体验", "交流作品与方法"],
      ["wrap", "收尾", "分享学习心得"],
      ["after", "回顾", "继续交流"],
    ],
    matchGoals: ["认识同学", "相互学习"],
    facets: [],
  },
  custom: {
    lens: "pro",
    phases: [
      ["pre", "报名", "提前认识想见的人"],
      ["checkin", "集合", "找到同行的人"],
      ["during", "同行", "当面交流"],
      ["wrap", "分享", "交流途中见闻"],
      ["after", "回顾", "保持联系"],
    ],
    matchGoals: ["认识想认识的人"],
    facets: [],
  },
};

const DEFAULT_SIZE = 200;

export function phaseKeys(template: EventTemplateId) {
  return PRESETS[template].phases.map(([key]) => key);
}

export function buildEventProfile(input: {
  kind: EventKind;
  template?: EventTemplateId;
  start?: string | null;
  end?: string | null;
  audience: string;
  capacity: number | null;
  version: number;
}): EventProfile {
  const template = input.template ?? input.kind;
  const preset = PRESETS[template];
  const phases = preset.phases.map(([id, label, goal]) => ({
    id,
    label,
    goal,
    guide: phaseGuide(template, id),
  }));
  return EventProfile.parse({
    kind: input.kind,
    audience: input.audience,
    size: input.capacity ?? DEFAULT_SIZE,
    phases: placePhases(phases, input.start, input.end),
    template_id: template,
    time_zone: "Asia/Shanghai",
    phase_source: "default",
    lens: BUILTIN_LENSES[preset.lens],
    match_goals: preset.matchGoals,
    facets: preset.facets,
    contact_defaults: { wechat_id: "connected" },
    version: input.version,
  });
}
