import { usableFor } from "@jiaoji/policy";
import { containsContact, toFact, type FactRow } from "../model";
import type { Draft } from "./types";

/** 收回访谈用途后，连此前发给助手的事实编号也不可再用。 */
export function availableToBuilder(row: FactRow) {
  if (row.blockType === "gallery" || row.blockType === "contact") return false;
  if (containsContact(row.text) || containsContact(row.data)) return false;
  return usableFor("build", toFact(row), { matchConsent: false });
}

export function builderDraft(draft: Draft): Draft {
  return { ...draft, rows: new Map([...draft.rows].filter(([, row]) => availableToBuilder(row))) };
}
