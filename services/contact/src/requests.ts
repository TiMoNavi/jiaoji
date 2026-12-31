import { lockEvent, type Db } from "@jiaoji/db";
import type {
  CONTACT_SUBMISSION,
  EventGate,
  InternalApi,
  IntroductionRequest,
  RecommendationProof,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { contactGrants } from "./db";
import { sentAt } from "./limits";
import { grantFields, queueIntroduction } from "./notifications";
import {
  access,
  bind,
  inScope,
  now,
  onlySharedEvent,
  publishedEnds,
  requireOpen,
  running,
  type Access,
  type ExchangeServices,
} from "./scope";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type EventReader = ExchangeServices["events"] & {
  lockedGate?: (tx: Transaction, eventId: string) => Promise<EventGate>;
};
type Submission = InternalApi<typeof CONTACT_SUBMISSION>;
type Pair = { requesterId: string; targetId: string };
type Request = Pair & {
  eventId: string;
  message: string | null;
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

function currentPair(db: Pick<Db, "select">, { requesterId, targetId }: Pair) {
  const filter = and(
    or(
      and(eq(contactGrants.requesterId, requesterId), eq(contactGrants.targetId, targetId)),
      and(eq(contactGrants.requesterId, targetId), eq(contactGrants.targetId, requesterId)),
    ),
    inArray(contactGrants.status, ["pending", "accepted", "ignored"]),
  );
  // 旧数据可能有多封被跳过的申请。已有好友和真正的待处理申请优先。
  return db
    .select(requestFields)
    .from(contactGrants)
    .where(filter)
    .orderBy(
      sql`case when ${contactGrants.status} = 'ignored' then 1 else 0 end`,
      desc(contactGrants.createdAt),
    )
    .limit(1);
}

function validSource(request: Request, proof: RecommendationProof | null) {
  if (!request.recommendationId) return proof === null;
  return (
    proof !== null &&
    proof.user_id === request.requesterId &&
    proof.target_id === request.targetId &&
    proof.event_id === request.eventId &&
    proof.recommendation_id === request.recommendationId &&
    proof.requester_admission_id === request.requesterAdmissionId &&
    proof.target_admission_id === request.targetAdmissionId
  );
}

async function prepare(
  db: Db,
  services: ExchangeServices,
  userId: string,
  input: IntroductionRequest,
) {
  const requesterId = userId.toLowerCase();
  const targetId = input.target_id;
  if (requesterId === targetId) throw new AppError("bad_request", "不能向自己发送介绍请求");
  if (input.recommendation_id && !input.event_id) {
    throw new AppError("validation_failed", "从推荐发起介绍时请指定本场活动");
  }
  const eventId = input.event_id ?? (await onlySharedEvent(services, requesterId, targetId));
  const pair = { requesterId, targetId, eventId };
  const [current] = await currentPair(db, pair);
  const scope = await access(
    services,
    current && current.status !== "accepted" ? [pair, current] : [pair],
  );
  const request = {
    ...pair,
    ...bind(scope, pair),
    message: input.message || null,
    recommendationId: input.recommendation_id ?? null,
    requestId: input.request_id ?? null,
  };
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
    sent.via !== "request" ||
    !inScope(scope, sent)
  ) {
    throw new AppError("conflict", "这次操作已失效，请刷新后再试");
  }
  return {
    id: sent.id,
    status: sent.status === "ignored" ? "pending" : sent.status,
    already_sent: true,
  };
}

async function prior(tx: Transaction, scope: Access, request: Request, observed?: string) {
  const [active] = await currentPair(tx, request).for("update");
  if (!active) return;
  if (active.status === "accepted" && !active.revokedAt) {
    return { id: active.id, status: "accepted", already_sent: true };
  }
  const reverseAfterSkip =
    active.status === "ignored" && active.requesterId !== request.requesterId;
  if (!reverseAfterSkip && running(scope, active.eventId) && inScope(scope, active)) {
    return existing(active, request);
  }
  // 另一个事务刚建的请求尚未核过场次，不能当成失效请求替换。
  if (active.id !== observed) throw new AppError("conflict", "请求已更新，请刷新后再试");
  await tx
    .update(contactGrants)
    .set({ status: "revoked", decidedAt: null, revokedAt: now(scope.directory) })
    .where(eq(contactGrants.id, active.id));
}

function existing(active: Stored, request: Pair) {
  if (active.requesterId !== request.requesterId) {
    return { id: active.id, status: "incoming", already_sent: true };
  }
  return { id: active.id, status: "pending", already_sent: true };
}

/** 取完本地写锁再核对。同库可与取消串行，分库以活动服务的最后一次授权为准。 */
export async function confirmEventOpen(tx: Transaction, scope: Access, eventId: string) {
  const events: EventReader = scope.directory.events;
  const { lockedGate } = events;
  // 同进程入口自己持锁并复用当前事务。远程 gates 只读，不反向请求联系服务或重取锁。
  if (!lockedGate) await lockEvent(tx, eventId);
  const reader = lockedGate
    ? { gates: async () => ({ events: [await lockedGate(tx, eventId)] }) }
    : events;
  const deadlines = await publishedEnds(reader, [eventId]).catch(() => {
    throw new AppError("unavailable", "暂时无法核对活动状态，请稍后重试");
  });
  requireOpen({ ...scope, deadlines }, eventId);
}

async function insertRequest(
  tx: Transaction,
  scope: Access,
  request: Request,
  services: ExchangeServices,
) {
  const createdAt = await sentAt(tx, services, request);
  await confirmEventOpen(tx, scope, request.eventId);
  const [grant] = await tx
    .insert(contactGrants)
    .values({ ...request, via: "request", status: "pending", createdAt })
    .returning(grantFields);
  await queueIntroduction(tx, grant!);
  return { id: grant!.id, status: grant!.status, already_sent: false };
}

async function sendIntroduction(
  db: Db,
  services: ExchangeServices,
  { user_id, input, proof }: Parameters<Submission["submitIntroduction"]>[0],
) {
  const { scope, request, observed } = await prepare(db, services, user_id, input);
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
    const replayed = await replay(tx, scope, request);
    // 首次送达可能恰好让对方暂停被推荐。已核实原身份、入场和申请的重试只能取原回执。
    if (replayed) return replayed;
    if (!validSource(request, proof))
      throw new AppError("forbidden", "推荐已经失效，请先核对收件箱。");
    if (!request.message) throw new AppError("validation_failed", "请先写一句申请理由。");
    const duplicate = await prior(tx, scope, request, observed);
    return duplicate ?? insertRequest(tx, scope, request, services);
  });
}

export function createContactSubmission(db: Db, services: ExchangeServices): Submission {
  return { submitIntroduction: (submission) => sendIntroduction(db, services, submission) };
}
