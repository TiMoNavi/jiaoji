import type { EvidenceCard } from "./types";
import type { Quote } from "./proof";

/** 只引用核验后的原句。卡片不接触需要正文、排名信号和模型文案。 */
export function helpCard(their: Quote, own: Quote | null): EvidenceCard {
  const first = their.project
    ? `本场项目记录显示，对方参与了${their.text}。可以聊聊这份作品和具体分工。`
    : `对方写道「${their.text}」，你可以就这件事向对方请教。`;
  const second = own ? `你提到「${own.text}」，这也能帮到对方。` : "";
  return {
    kind: own ? "mutual" : "help",
    reason: first + second,
    fact_ids: [their.id],
    viewer_fact_ids: own ? [own.id] : [],
  };
}

export function interestCard(their: Quote, own: Quote | null): EvidenceCard {
  const intro = own ? `你提到「${own.text}」，` : "";
  return {
    kind: "interest",
    reason: `${intro}对方提到「${their.text}」，可以从共同兴趣聊起。`,
    fact_ids: [their.id],
    viewer_fact_ids: own ? [own.id] : [],
  };
}
