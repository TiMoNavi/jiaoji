import type { PolicyFact } from "@jiaoji/policy";
import type { FactRole } from "@jiaoji/schema";

/** 一条已发布（冻结修订）的事实，带权限判定要用的字段；不做权限判断 */
export interface PublishedFact {
  id: string;
  role: FactRole;
  block: string;
  text: string;
  data: unknown;
  policy: PolicyFact;
}
