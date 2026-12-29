import { phaseFocus, type MatchContext } from "./types";
import { escapedText } from "./verify";

const direction = {
  recruiting: "优先找明确愿意围绕该主题参与协作的队友。",
  workshop: "优先找做过类似工作、能解难的人，要看具体排查和解决经验。",
  showcase: "优先找本场作品作者，分清团队和个人贡献。",
};

const criteria = {
  recruiting:
    "先找同主题的潜在队友。首角度的必须项核对本人对该主题的协作意愿。具体技能、角色、作品经历单独判断，原话没有要求时仅作加分。缺少提问人的事实就不要求或断言双方互补。",
  workshop: "首角度核对解决同类问题的实际经历，不能仅靠项目名称或技术标签。",
  showcase: "首角度核对相关本场作品及本人的贡献，不能把全队成果算给个人。",
};

export function phaseAdvice(context: MatchContext, stage: string) {
  const focus = phaseFocus(context);
  if (!focus) return "结合本场实际情况理解需求，优先尊重本人明确提出的问题。";
  const lines = [
    "原话中明确提出的目标、条件及排除项始终优先。时段只能帮助理解开放话题，不能更改本人要求。",
    "仅当对方只想认识某个主题的人时，" + direction[focus],
  ];
  if (stage === "意图理解")
    lines.push(
      "在 intent 增加 requestScope。只给主题、没有限定对象时填 topic。提到具体角色、成果、能力或限制时填 specific，限制如实写入 constraints。不要把时段偏好写成本人要求。",
    );
  if (stage === "需求推理")
    lines.push("对照 <query> 原话纠正摘要偏差。仅在开放话题下，" + criteria[focus]);
  if (stage === "批量评估") {
    lines.push(
      "逐个按该角度评估，不能靠活动背景补证据。facts 只填该候选 fact 的临时编号，引用保留主题、动作和限定词。",
    );
    if (focus === "recruiting")
      lines.push(
        "只在标准核对意愿本身时，明确表达愿意参与同主题协作的原文可直接证明意愿，逐字引用才可给 2 以上。过去合作、招募他人、否定或主题不符均不证明本人愿意。意愿不证明能力、履历或互补，也不提高实力可信度。",
      );
  }
  if (stage === "推荐文案" || stage === "文案核对")
    lines.push(
      "意愿只说明愿意做，不能写成经历或承诺。仅按原文说明已做的具体动作，不推断效果、专长和空闲时间，开场问题也不预设未写出的事实。",
    );
  return lines.join("\n");
}

export function originalRequest(query?: string, context?: MatchContext) {
  if (!context || !query) return "";
  const current = escapedText(query, context).trim();
  return current ? "<query>" + current + "</query>\n" : "";
}
