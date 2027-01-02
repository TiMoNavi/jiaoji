import { safeText } from "./authorization";
import { constrainedClaim, incompatible } from "./constraints";
import { relevance, topics } from "./terms";
import type { EvidenceCard, EvidenceFact } from "./types";

type Requests = readonly { text: string }[];

// 话题只影响顺序。职业名、正在做的事情或本人自述都不能证明 TA 能解决某个问题。
function order(facts: readonly EvidenceFact[], requests: Requests) {
  const subjects = requests
    .filter(({ text }) => !incompatible(text, facts))
    .map(({ text }) => topics(text));
  return facts
    .filter((fact) => fact.role !== "none" && fact.block !== "本场项目")
    .map((fact) => {
      const words = topics(fact.text);
      const relevant = !["interest", "style"].includes(fact.role) && !constrainedClaim(fact.text);
      const score = relevant ? Math.max(0, ...subjects.map((item) => relevance(words, item))) : 0;
      return { fact, score };
    })
    .sort((a, b) => b.score - a.score);
}

// 不能删掉后面的条件和否定。短句放不下时，只介绍到哪里看。
export function memberCard(facts: readonly EvidenceFact[], requests: Requests) {
  const ordered = order(facts, requests);
  const card: EvidenceCard = {
    kind: "member",
    reason: "TA 也参加了这场活动，可以先看看个人说明书",
    fact_ids: [],
    viewer_fact_ids: [],
  };
  for (const { fact } of ordered) {
    const prefix = fact.role === "interest" ? "TA 的兴趣栏写着" : "TA 写道";
    const line = prefix + "「" + fact.text + "」";
    if (line.length > 30 || /[\r\n]/u.test(line) || !safeText(line)) continue;
    card.reason = line;
    card.fact_ids.push(fact.id);
    break;
  }
  return { card, related: Boolean(ordered[0]?.score) };
}
