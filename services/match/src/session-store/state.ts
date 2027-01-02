import { EventPhase, MatchFit, NeedView, PersonBrief, PersonCoverage, Uuid } from "@jiaoji/schema";
import { z } from "zod";
import { redactForModel } from "../safety";
import { MatchError } from "../service/results";
import type { SessionState } from "../service/types";

const id = Uuid.transform((value) => value.toLowerCase());
const ids = z.array(id);
const run = z.object({
  id,
  query: z.string(),
  goal: z.string().optional(),
  angles: z.record(z.string(), z.string()),
  angleDefs: NeedView.shape.angles.optional(),
  people: z.array(
    z.object({
      id,
      recommendation_id: id.optional(),
      angle: z.string(),
      fit: MatchFit,
      coverage: z.array(PersonCoverage),
    }),
  ),
});

// 旧的自述、页面和联系方式不能代替当前发布版。只保留问答确实用到的简卡字段。
const brief = PersonBrief.pick({
  recommendation_id: true,
  angle: true,
  fit: true,
  reason: true,
  evidence: true,
  note: true,
  opener: true,
});
const state = z.object({
  eventId: id,
  phaseId: EventPhase.shape.id.nullable().optional(),
  phaseVersion: z.int().nonnegative(),
  admissionId: id.optional(),
  viewerPublication: z.int().nonnegative().optional(),
  viewerConsentRevision: z.string().min(1).optional(),
  recommendationIntents: z.record(id, z.string()).optional(),
  known: ids,
  skipped: ids,
  interested: ids,
  seen: ids,
  hints: z.array(z.string()),
  runs: z.array(run),
  drafts: z.array(z.object({ id, person: id, note: z.string() })),
  briefs: z.record(id, brief),
});

export type ScopedSession = SessionState &
  Partial<
    Pick<
      z.infer<typeof state>,
      | "eventId"
      | "phaseId"
      | "phaseVersion"
      | "admissionId"
      | "viewerPublication"
      | "viewerConsentRevision"
      | "recommendationIntents"
    >
  >;

export function account(value: string) {
  const result = id.safeParse(value);
  if (!result.success) throw new MatchError("找人会话编号不正确，请重新打开");
  return result.data;
}

export function identify(key: string) {
  const [viewerId, conversationId, ...extra] = key.split(":");
  if (!viewerId || !conversationId || extra.length) throw new MatchError("找人会话编号不正确");
  const viewer = account(viewerId);
  return { viewer, key: viewer + ":" + account(conversationId) };
}

export function checked(raw: unknown) {
  const result = state.safeParse(raw);
  if (!result.success) throw new MatchError("缺少当前活动或时段信息，请重新进入找人会话");
  return result.data;
}

export function binding(row: ScopedSession) {
  if (!row.eventId) return;
  const { eventId, phaseId, phaseVersion, admissionId, viewerPublication, viewerConsentRevision } =
    row;
  return JSON.stringify({
    eventId,
    phaseId,
    phaseVersion,
    admissionId,
    viewerPublication,
    viewerConsentRevision,
  });
}

function withoutContacts(row: ScopedSession) {
  return JSON.stringify(row, function (this: unknown, key: string, value: unknown) {
    // 时段编号和授权版本可能恰好含一段类似手机号的数字。只跳过已校验的顶层标识。
    if (this === row && (key === "phaseId" || key === "viewerConsentRevision")) return value;
    if (typeof value !== "string" || Uuid.safeParse(value).success) return value;
    return redactForModel(value);
  });
}

export function encode(viewer: string, input: ScopedSession) {
  const row = checked(input);
  const people = new Set([
    viewer,
    ...row.known,
    ...row.skipped,
    ...row.interested,
    ...row.seen,
    ...Object.keys(row.briefs),
    ...row.runs.flatMap((entry) => entry.people.map((person) => person.id)),
    ...row.drafts.map((draft) => draft.person),
  ]);
  return {
    eventId: row.eventId,
    people: JSON.stringify([...people]),
    data: withoutContacts(row),
    binding: binding(row),
  };
}
