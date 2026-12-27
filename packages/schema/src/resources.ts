import { z } from "zod";

/** 供给和本场需要共用分类。依次为技能、时间、资金、渠道人脉、场地设备、数据、岗位、经验。 */
export const ResourceKind = z.enum([
  "skill",
  "time",
  "funding",
  "network",
  "equipment",
  "data",
  "job",
  "experience",
]);
export type ResourceKind = z.infer<typeof ResourceKind>;
