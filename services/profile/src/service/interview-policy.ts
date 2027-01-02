import { usableFor } from "@jiaoji/policy";
import { containsContact, metaOf, sourceOf, toFact, type FactRow } from "../model";
import type { Draft } from "./types";

type Selection = readonly string[] | undefined;

/** 本人确认的是画像内容。撤销材料后，工具不能再引用原件或复用未确认的推断。 */
export function availableSource(row: FactRow, selected: Selection) {
  const source = sourceOf(row);
  if (source.kind !== "link" && source.kind !== "file") return true;
  return !!source.materialId && !!selected?.includes(source.materialId);
}

/** 收回访谈用途后，连此前发给助手的事实编号也不可再用。 */
export function availableToBuilder(row: FactRow, selected: Selection) {
  if (metaOf(row).registration) return false;
  if (row.status !== "confirmed" && !availableSource(row, selected)) return false;
  if (row.blockType === "gallery" || row.blockType === "contact") return false;
  if (containsContact(row.text) || containsContact(row.data)) return false;
  return usableFor("build", toFact(row), { matchConsent: false });
}

export function builderDraft(draft: Draft, selected: Selection): Draft {
  return {
    ...draft,
    rows: new Map([...draft.rows].filter(([, row]) => availableToBuilder(row, selected))),
  };
}
