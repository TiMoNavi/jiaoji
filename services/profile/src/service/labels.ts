/** 同一积木里“是不是同一条”的标签：项目、能给等看标题，经历看角色和时间段 */
export function labelKey(block: string, data: Record<string, unknown>): string | undefined {
  const pick = (...keys: string[]) =>
    keys.map((k) => data[k]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  if (block === "experience") {
    const period = pick("period") ?? [pick("start"), pick("end")].filter(Boolean).join("–");
    return period ? `${pick("title")} · ${period}`.replace(/\s+/g, "") : undefined;
  }
  if (["projects", "offers", "seeking", "interests", "links", "featured", "repos"].includes(block))
    return pick("title", "name")?.replace(/\s+/g, "");
  return undefined;
}

/** text 是这条事实本身的一句话（搜索、推荐、页面兜底都用它），不是“补充项目描述”这样的修改说明 */
export const NOTE_LIKE = /^\s*(补充|更新|修改|完善|改写|调整|补全|新增|添加)/u;

export function autoText(block: string, data: Record<string, unknown>): string {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const label = ["title", "name", "headline", "statement", "school", "question", "word", "language"]
    .map((k) => str(data[k]))
    .find(Boolean);
  const detail = [
    data.description,
    Array.isArray(data.details) ? data.details.find((x) => typeof x === "string") : undefined,
    data.detail,
    data.resources,
    data.note,
    data.text,
  ]
    .map(str)
    .find((v) => v && v !== label);
  const text = [label, detail].filter(Boolean).join("：");
  return (text || block).slice(0, 300);
}
