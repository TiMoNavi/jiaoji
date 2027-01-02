import { EventPhase, Uuid } from "@jiaoji/schema";
import { z } from "zod";
import type { PairSnapshot } from "../evidence/types";

export interface RefreshResult {
  phaseId: string | null;
  phaseVersion: number;
  candidates: readonly { userId: string; priority: number; snapshot: PairSnapshot }[];
}

export type RefreshCompute = (
  eventId: string,
  viewerId: string,
  signal: AbortSignal,
) => Promise<RefreshResult | null>;

// 只投影重新核验需要的字段。业务回调即使多传了文案、需求或姓名，
// 也不会直接序列化到 Redis。读回后仍应按双方当前资格逐对复核。
const member = z.object({
  user_id: Uuid,
  pub_no: z.int().nonnegative(),
  consent_revision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  needs: z.array(z.object({ id: Uuid, version: z.int().positive() })).max(500),
});
const pair = z.object({
  userId: Uuid,
  priority: z.int().min(0).max(3),
  snapshot: z.object({
    eventId: Uuid,
    viewer: member,
    candidate: member,
    revision: z.string().regex(/^[a-f0-9]{64}$/),
  }),
});
const result = z.object({
  phaseId: EventPhase.shape.id.nullable(),
  phaseVersion: z.int().nonnegative(),
  candidates: z.array(pair).max(20),
});

export function checkResult(event: string, viewer: string, raw: unknown): RefreshResult {
  const valid = result.safeParse(raw);
  if (!valid.success) throw new Error("推荐版本信息无效");
  const users = new Set([viewer]);
  for (const { userId, snapshot } of valid.data.candidates) {
    if (
      users.has(userId) ||
      snapshot.eventId !== event ||
      snapshot.viewer.user_id !== viewer ||
      snapshot.candidate.user_id !== userId
    )
      throw new Error("推荐的场次、查看者或候选不一致");
    users.add(userId);
  }
  return valid.data;
}

export function encode(event: string, viewer: string, data: RefreshResult | null) {
  if (data === null) return [""];
  const row = checkResult(event, viewer, {
    phaseId: data.phaseId,
    phaseVersion: data.phaseVersion,
    candidates: data.candidates.slice(0, 20),
  });
  return [JSON.stringify(row), ...row.candidates.map((candidate) => candidate.userId)];
}
