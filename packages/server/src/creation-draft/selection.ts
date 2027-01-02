import { CreationDraft, type DraftDescription } from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import { draftReference } from "./privacy";

export type VerifiedChoices = {
  opening: readonly string[];
  facts: readonly (readonly string[])[];
  closing: readonly string[];
};

/** 每组都由宿主提供完整候选句。同一项事实不允许消失、重复或由模型改写。 */
export function selectFacts(spec: DraftDescription, source: VerifiedChoices) {
  const field = spec.fields[0];
  const groups = [source.opening, ...source.facts, source.closing].map((group) => [...group]);
  const longest = groups.map((group) => Math.max(...group.map((line) => line.length)));
  if (
    spec.fields.length !== 1 ||
    field?.policy !== "select" ||
    groups.length < 3 ||
    groups.length > 9 ||
    groups.some((group) => group.length < 1 || group.length > 4) ||
    longest.reduce((total, count) => total + count, 4) > field.length ||
    !groups.flat().every(draftReference) ||
    !draftReference(groups.flat().join(""))
  )
    throw new AppError("validation_failed", "暂时无法核对起草依据，请重新打开核对");
  const choices = groups.map((group, index) =>
    Object.fromEntries(group.map((sentence, i) => [String(index + 1) + "ABCD"[i], sentence])),
  );
  const content = [
    spec.title + "。" + (field.hint ?? ""),
    "每组句子选择一种自然、语气一致的表达。首组作开头，末组收尾，中间各组按阅读顺序排列。",
    "每个数字恰好选一次。只返回一个 JSON 对象，值为选中的完整编号数组，不要另写句子。示例格式如下。",
    JSON.stringify({ [field.key]: choices.map((group) => Object.keys(group)[0]) }),
  ].join("\n");
  return {
    system: content,
    user: JSON.stringify(choices),
    verify: (candidate: unknown) => ordered(spec.id, field.key, choices, candidate),
  };
}

function ordered(id: string, key: string, groups: Record<string, string>[], candidate: unknown) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return;
  if (Object.keys(candidate).length !== 1 || !Object.hasOwn(candidate, key)) return;
  const order = (candidate as Record<string, unknown>)[key];
  if (!Array.isArray(order) || order.length !== groups.length) return;
  const seen = new Set<number>();
  const lines: string[] = [];
  for (const code of order) {
    if (typeof code !== "string" || !/^[1-9][A-D]$/u.test(code)) return;
    const index = Number(code[0]) - 1;
    const line = groups[index]?.[code];
    if (!line || seen.has(index)) return;
    if ((index === 0 || index === groups.length - 1) && index !== seen.size) return;
    seen.add(index);
    lines.push(line);
  }
  const value = [lines[0], lines.slice(1, -1).join(""), lines.at(-1)].join("\n\n");
  if (draftReference(value))
    return CreationDraft.parse({ id, fields: [{ key, value, origin: "selected" }] });
}
