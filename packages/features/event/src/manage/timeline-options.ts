import {
  EntranceKind,
  findBlock,
  type PhaseGuide,
  type PhaseLayout,
  type PhasePeriod,
} from "@jiaoji/schema";
import type { EntryChoice } from "./entries-model";

export const periods: Record<PhasePeriod, string> = {
  before: "活动前",
  live: "现场",
  after: "活动后",
};
export const layouts: Record<PhaseLayout, string> = {
  welcome: "认识新朋友",
  recruiting: "寻找队友",
  workshop: "交流与协作",
  showcase: "展示作品",
  review: "活动回顾",
};
export const approaches: Record<PhaseGuide["via"], string> = {
  discover: "看看推荐",
  talk: "对话找人",
  team: "从队伍找人",
};

export type Prompt = PhaseGuide["button"];
type FixedTarget = Exclude<Prompt["target"], EntryChoice["kind"]>;
const common: Record<FixedTarget, string> = {
  info: "活动介绍",
  profile: "我的画像",
  recommend: "推荐",
  members: "参加者名单",
  announcement: "主办方公告",
  registration: "报名信息",
  materials: "活动资料",
  inbox: "收到的申请",
  connections: "已连接的人",
  recap: "活动回顾",
};

export type Destination = { title: string; prompt: Prompt };
export const address = (prompt: Prompt) => prompt.activity_id ?? prompt.target;

export function destinations(entries: EntryChoice[], current: Prompt): Destination[] {
  const options: Destination[] = Object.entries(common).map(([target, label]) => ({
    title: label,
    prompt: { target: target as FixedTarget, label },
  }));
  for (const item of entries) {
    const suffix = item.open ? "" : "（未开放）";
    const id = item.id ? { activity_id: item.id } : {};
    options.push({
      title: item.title + suffix,
      prompt: { target: item.kind, label: item.title.slice(0, 32), ...id },
    });
  }
  if (!options.some(({ prompt }) => address(prompt) === address(current))) {
    const base = findBlock(current.target)?.label ?? current.label;
    const fallback = !current.activity_id && entries.some((item) => item.kind === current.target);
    options.push({
      title: fallback ? base + "（按本场可用入口）" : base + "（原入口不可用）",
      prompt: current,
    });
  }
  return options;
}

export function highlighted(guide: PhaseGuide, entry: EntryChoice) {
  return guide.focus.includes(entry.kind) || !!(entry.id && guide.focus_ids?.includes(entry.id));
}

/** 旧配置可突出整个种类，取消其中一个实例时保留同类的其他选择。 */
export function toggleFocus(
  guide: PhaseGuide,
  entry: EntryChoice,
  entries: EntryChoice[],
): PhaseGuide {
  const ids = new Set(guide.focus_ids);
  const kinds = new Set(guide.focus);
  if (kinds.delete(entry.kind)) {
    for (const item of entries) if (item.kind === entry.kind && item.id) ids.add(item.id);
    if (entry.id) ids.delete(entry.id);
  } else if (entry.id) {
    if (!ids.delete(entry.id)) ids.add(entry.id);
  } else kinds.add(entry.kind);
  return { ...guide, focus: [...kinds], focus_ids: [...ids] };
}

export function focusTitles(guide: PhaseGuide, entries: EntryChoice[]) {
  const names = entries.filter((entry) => highlighted(guide, entry)).map((choice) => choice.title);
  for (const kind of guide.focus) {
    if (EntranceKind.safeParse(kind).success && !entries.some((entry) => entry.kind === kind))
      names.push(findBlock(kind)?.label ?? "原入口");
  }
  return names;
}
