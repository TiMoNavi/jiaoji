import { z } from "zod";
import { Uuid } from "./common";

/** 模型只选视图和当前对话里的人，不能填入分数、人数、标签或引用。 */
const selection = {
  kind: z.enum(["person", "pair", "event"]),
  person_id: Uuid.optional(),
};
function hasTarget(input: { kind: string; person_id?: string | undefined }) {
  return (input.kind === "event") === (input.person_id === undefined);
}
export const UiShowSkillsArgs = z
  .strictObject({
    ...selection,
    position: z.int().min(1).max(6).optional(),
  })
  .refine(({ kind, person_id, position }) => {
    const targets = Number(person_id !== undefined) + Number(position !== undefined);
    return targets === (kind === "event" ? 0 : 1);
  });
export type UiShowSkillsArgs = z.infer<typeof UiShowSkillsArgs>;

/** 对话历史仅存查询目标，不保存引用原话或全场名单。 */
export const SkillChartRef = z
  .strictObject({
    ...selection,
    event_id: Uuid,
    conversation_id: Uuid,
  })
  .refine(hasTarget);
export type SkillChartRef = z.infer<typeof SkillChartRef>;

export const SkillEvidence = z.strictObject({
  person_id: Uuid,
  fact_id: z.string().min(1).max(80),
  kind: z.enum(["practice", "statement"]),
  quote: z.string().trim().min(1).max(500),
  source: z.string().trim().min(1).max(100),
});
export type SkillEvidence = z.infer<typeof SkillEvidence>;
const subject = z.strictObject({
  id: Uuid,
  name: z.string().trim().min(1).max(40),
  self: z.boolean(),
});
const row = z.strictObject({
  skill: z.string().trim().min(1).max(60),
  count: z.int().min(1).max(5000),
  evidence: z.array(SkillEvidence).min(1).max(5000),
});
const chart = z.strictObject({
  kind: selection.kind,
  people: z.array(subject).max(5000),
  rows: z.array(row).max(60),
});

/** 同一项的格数按事实去重，人数按人去重。没有原话就不能单独填数字。 */
export const SkillChart = chart.refine(({ kind, people, rows }) => {
  const ids = new Set(people.map((person) => person.id));
  if (ids.size !== people.length || new Set(rows.map((r) => r.skill)).size !== rows.length)
    return false;
  if (kind === "person" && (people.length !== 1 || people[0]?.self)) return false;
  if (kind === "pair" && (people.length !== 2 || !people[0]?.self || people[1]?.self)) return false;
  const sources = new Set(rows.flatMap((r) => r.evidence.map((item) => item.person_id)));
  if (kind === "event" && sources.size !== ids.size) return false;
  return rows.every(({ count, evidence }) => {
    const expected =
      kind === "event" ? new Set(evidence.map((item) => item.person_id)).size : evidence.length;
    if (count !== expected) return false;
    const keys = new Set(evidence.map((item) => item.person_id + ":" + item.fact_id));
    return keys.size === evidence.length && evidence.every((item) => ids.has(item.person_id));
  });
});
export type SkillChart = z.infer<typeof SkillChart>;
export const skillChartPath = (id: string) => "/conversations/" + Uuid.parse(id) + "/skills";
