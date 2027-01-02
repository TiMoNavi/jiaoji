import { phaseFocus, type Archetype, type Intent, type MatchContext } from "./types";

const openTopic =
  /^(?:我(?:们)?)?(?:想要?|希望|打算|能否|可以)?(?:认识|结识|找)(?:几位|一位|一些|几个|一个)?(?:做|从事|关注|参与)([\p{Script=Han}a-zA-Z0-9+.-]{2,22})的(?:人|朋友|同行|伙伴|同伴)[。？！?!]?$/u;
const requirement =
  /过|只|必须|不要|不能|需要|擅长|至少|最好|已经|有经验|负责|导师|老师|教练|讲师|作者|专家|工程师|设计师|合伙人|带队|评委|设备|采购|投资人|招聘|志愿者|队友|且|并且|或者/u;

const aims = {
  recruiting: {
    label: "愿意组队的同伴",
    check: "本人明确愿意参与相关小队的协作",
    actions: ["加入小队", "协作", "分工"],
  },
  workshop: {
    label: "能交流排障经历的人",
    check: "实际排查或修复过相关问题",
    actions: ["排查", "调试", "修复"],
  },
  showcase: {
    label: "本场作品的作者",
    check: "本人有本场相关作品署名或明确贡献",
    actions: ["本场作品", "作者", "演示"],
  },
};

/** 只识别整句刚好询问本场话题的情况。不能覆盖额外条件、对话补充或明确的角色要求。 */
export function subjectOf(query: string, context: MatchContext | undefined, intent: Intent) {
  if (!context || !phaseFocus(context) || !intent.requestScope) return;
  const subject = openTopic.exec(query.trim())?.[1];
  if (!subject || requirement.test(subject)) return;
  if (!context.title.includes(subject) && !context.description.includes(subject)) return;
  const plain = new Set([subject, "做" + subject, "从事" + subject, "参与" + subject]);
  if (intent.constraints.some((condition) => !plain.has(condition.trim()))) return;
  return subject;
}

/** 只校准开放话题的首个角度。其余角度、引用核验、证据等级、曝光限制仍按原流程。 */
export function focusOnPhase(
  angles: Archetype[],
  context: MatchContext | undefined,
  subject: string | undefined,
): Archetype[] {
  const focus = phaseFocus(context);
  if (!focus || !subject || !angles[0]) return angles;
  const { label, check, actions } = aims[focus];
  const first: Archetype = {
    id: angles[0].id,
    label,
    description: `围绕「${subject}」这个话题，核对${check}。不另设资历要求。`,
    concepts: [subject, ...actions],
    criteria: [{ id: "c1", importance: "must", text: `${subject}相关：${check}` }],
  };
  return [first, ...angles.slice(1)];
}
