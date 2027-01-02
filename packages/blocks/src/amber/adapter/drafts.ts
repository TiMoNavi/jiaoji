import type { PageModel, Section } from "../../model";
import type { AmberData } from "../types";

function draftKey(section: Section) {
  switch (section.node.type) {
    case "links":
      return "social";
    case "projects":
      return section.node.variant === "case" ? "cases" : "products";
    case "featured":
      return "featured-project";
    case "interests":
    case "gallery":
      return "life";
    case "ask_me":
      return "ask-me";
    default:
      return section.node.type;
  }
}

/* 草稿：本人视图里，每个栏目标出还有几条没确认（访客视图的事实里本来就没有草稿） */
export function markDrafts(model: PageModel, data: AmberData) {
  const drafts: Record<string, number> = {};
  for (const section of model.sections) {
    if (section.node.type === "text") {
      for (const fact of section.facts)
        if (fact.status === "draft") drafts[`text-${fact.id.slice(-6)}`] = 1;
      continue;
    }
    const key = draftKey(section);
    const count = section.facts.filter((fact) => fact.status === "draft").length;
    if (count) drafts[key] = (drafts[key] ?? 0) + count;
  }
  for (const cloud of data.clouds ?? []) {
    cloud.draft = drafts[cloud.id];
    delete drafts[cloud.id];
  }
  if (Object.keys(drafts).length) data.drafts = drafts;
}
