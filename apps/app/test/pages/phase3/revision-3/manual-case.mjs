import { ProfileData, newBlockId, newFactId } from "@jiaoji/schema";

export function withSkills(page) {
  const block = "strengths";
  const words = ["路径设计", "线路图", "手绘", "路口调研", "振动反馈"];
  const facts = words.map((word) => ({
    id: newFactId(),
    block,
    role: "evidence",
    text: word,
    data: { word },
    status: "confirmed",
    audience: "public",
    source: { kind: "withheld" },
  }));
  const skills = { id: newBlockId(), type: block, factIds: facts.map((fact) => fact.id) };
  page.profile = ProfileData.parse({
    ...page.profile,
    facts: [...page.profile.facts, ...facts],
    layout: { ...page.profile.layout, blocks: [...page.profile.layout.blocks, skills] },
  });
}
