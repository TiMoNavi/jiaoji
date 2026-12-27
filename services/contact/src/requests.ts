import type { Db } from "@jiaoji/db";
import { Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { contactGrants } from "./db";
import { grantFields, queueIntroduction } from "./notifications";
import {
  access,
  bind,
  inScope,
  now,
  onlySharedEvent,
  requireOpen,
  running,
  type Access,
  type ExchangeServices,
} from "./scope";

const id = Uuid.transform((value) => value.toLowerCase());
export const requestInput = z.strictObject({
  target_id: id,
  event_id: id.optional(),
  recommendation_id: id.nullish(),
  request_id: id.optional(),
  message: z.string().trim().min(1).max(500),
});

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Input = z.infer<typeof requestInput>;
type Pair = { requesterId: string; targetId: string };
type Request = Pair & {
  eventId: string;
  message: string;
  recommendationId: string | null;
  requestId: string | null;
  requesterAdmissionId: string;
  targetAdmissionId: string;
};
const requestFields = {
  ...grantFields,
  requestId: contactGrants.requestId,
  recommendationId: contactGrants.recommendationId,
};
type Stored = Pick<typeof contactGrants.$inferSelect, keyof typeof requestFields>;

function activePair({ requesterId, targetId }: Pair) {
  return and(
    or(
      and(eq(contactGrants.requesterId, requesterId), eq(contactGrants.targetId, targetId)),
      and(eq(contactGrants.requesterId, targetId), eq(contactGrants.targetId, requesterId)),
    ),
    inArray(contactGrants.status, ["pending", "accepted"]),
  );
}

async function checkSource(services: ExchangeServices, request: Request) {
  const { eventId, requesterId, targetId, recommendationId } = request;
  if (!recommendationId) return;
  if (!services.match) throw new AppError("unavailable", "暂时无法核对推荐，请稍后重试");
  const verified = await services.match.recommendationSource({
    event_id: eventId,
    user_id: requesterId,
    target_id: targetId,
    recommendation_id: recommendationId,
  });
  if (!verified.available) throw new AppError("forbidden", "推荐已经失效，请回到本场活动重新查看");
}

async function prepare(db: Db, services: ExchangeServices, userId: string, input: Input) {
  const requesterId = userId.toLowerCase();
  const targetId = input.target_id;
  if (requesterId === targetId) throw new AppError("bad_request", "不能向自己发送介绍请求");
  if (input.recommendation_id && !input.event_id) {
    throw new AppError("validation_failed", "从推荐发起介绍时请指定本场活动");
  }
  const eventId = input.event_id ?? (await onlySharedEvent(services, requesterId, targetId));
  const pair = { requesterId, targetId, eventId };
  const [current] = await db.select(grantFields).from(contactGrants).where(activePair(pair));
  const scope = await access(services, current?.status === "pending" ? [pair, current] : [pair]);
  const request = {
    ...pair,
    ...bind(scope, pair),
    message: input.message,
    recommendationId: input.recommendation_id ?? null,
    requestId: input.request_id ?? null,
  };
  await checkSource(services, request);
  return { scope, request, observed: current?.id };
}

async function replay(tx: Transaction, scope: Access, request: Request) {
  const { requesterId, requestId, eventId, targetId, recommendationId } = request;
  if (!requestId) return;
  const [sent] = await tx
    .select(requestFields)
    .from(contactGrants)
    .where(and(eq(contactGrants.requesterId, requesterId), eq(contactGrants.requestId, requestId)))
    .for("update");
  if (!sent) return;
  if (
    sent.eventId !== eventId ||
    sent.targetId !== targetId ||
    sent.recommendationId !== recommendationId ||
    !inScope(scope, sent)
  ) {
    throw new AppError("conflict", "这次操作已失效，请刷新后再试");
  }
  return {
    id: sent.id,
    status: sent.status === "ignored" ? "sent" : sent.status,
    already_sent: true,
  };
}

async function prior(tx: Transaction, scope: Access, request: Request, observed?: string) {
  const [active] = await tx
    .select(requestFields)
    .from(contactGrants)
    .where(activePair(request))
    .for("update");
  if (!active) return;
  if (active.status === "accepted" && !active.revokedAt) {
    return { id: active.id, status: "accepted", already_sent: true };
  }
  if (running(scope, active.eventId) && inScope(scope, active)) {
    return existing(active, request);
  }
  // 另一个事务刚建的请求尚未核过场次，不能当成失效请求替换。
  if (active.id !== observed) throw new AppError("conflict", "请求已更新，请刷新后再试");
  await tx
    .update(contactGrants)
    .set({ status: "revoked", revokedAt: now(scope.directory) })
    .where(eq(contactGrants.id, active.id));
}

function existing(active: Stored, request: Pair) {
  if (active.requesterId !== request.requesterId) {
    throw new AppError("conflict", "对方已向你发出请求，请在收件箱中处理");
  }
  return { id: active.id, status: active.status, already_sent: true };
}

export async function sendIntroduction(
  db: Db,
  services: ExchangeServices,
  userId: string,
  input: Input,
) {
  const { scope, request, observed } = await prepare(db, services, userId, input);
  return db.transaction(async (tx) => {
    // 唯一约束不区分方向，两人同时点击也必须按同一顺序检查。
    const pair = [request.requesterId, request.targetId].sort().join(":");
    if (request.requestId) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${"request:" + request.requestId}))`,
      );
    }
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"contact:" + pair}))`);
    requireOpen(scope, request.eventId);
    const duplicate =
      (await replay(tx, scope, request)) ?? (await prior(tx, scope, request, observed));
    if (duplicate) return duplicate;
    requireOpen(scope, request.eventId);
    const [grant] = await tx
      .insert(contactGrants)
      .values({ ...request, via: "request", status: "pending", createdAt: now(services) })
      .returning(grantFields);
    await queueIntroduction(tx, grant!);
    return { id: grant!.id, status: grant!.status, already_sent: false };
  });
}

const missing = () => new AppError("not_found", "找不到这条请求");
const decided = () => new AppError("conflict", "这条请求已经处理过了");

export async function decideIntroduction(
  db: Db,
  services: ExchangeServices,
  userId: string,
  grantId: string,
  decision: "accepted" | "ignored",
) {
  const target = and(
    eq(contactGrants.id, grantId),
    eq(contactGrants.targetId, userId),
    eq(contactGrants.via, "request"),
  );
  const [initial] = await db.select(grantFields).from(contactGrants).where(target);
  if (!initial) throw missing();
  if (initial.status !== "pending") throw decided();
  const scope = await access(services, [initial]);
  await db.transaction(async (tx) => {
    const [grant] = await tx.select(grantFields).from(contactGrants).where(target).for("update");
    if (!grant) throw missing();
    if (grant.status !== "pending") throw decided();
    if (!inScope(scope, grant)) throw missing();
    requireOpen(scope, grant.eventId);
    const [updated] = await tx
      .update(contactGrants)
      .set({ status: decision, decidedAt: now(services) })
      .where(target)
      .returning(grantFields);
    if (decision === "accepted") await queueIntroduction(tx, updated!);
  });
}
