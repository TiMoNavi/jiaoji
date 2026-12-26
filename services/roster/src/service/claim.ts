import type {
  RosterClaim,
  RosterClaimResult,
  RosterEvent,
  RosterMethod,
  RosterPrefill,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, isNull, ne, or, type SQL } from "drizzle-orm";
import { hasApplication, requestStudent, referenceFor } from "./applications";
import { approvedStudent } from "../forms/clearance";
import { discardExpiredChecks } from "../forms/checks";
import { entries, rosters, studentApplications } from "../db";
import { claimedBy, eventByCode, settings } from "./access";
import { sha } from "./credentials";
import { assertAvailable, isReserved } from "./reservations";
import { checkApplicant, grant, memberState, prepareGrant, type Ownership } from "./grant";
import { queueClaim, rosterTransaction } from "./locking";
import type { RosterRuntime } from "./runtime";
import { checkPurpose } from "./settings";
import type { Duty, Transaction } from "./types";

interface Request {
  event: RosterEvent;
  userId: string;
  input: RosterClaim;
}

async function requireMethod(database: Pick<RosterRuntime["db"], "select">, request: Request) {
  const config = await settings(database, request.event.id);
  if (!config?.methods.includes(request.input.method)) {
    throw new AppError("forbidden", "这场活动没有开这种核验方式");
  }
  checkPurpose(request.event, config.admits);
  return config;
}

async function proof(runtime: RosterRuntime, { event, userId, input }: Request) {
  if (input.method === "phone" || input.method === "email") {
    const verified = await runtime.identity.verified({ user_id: userId });
    return input.method === "phone"
      ? inArray(entries.phoneDigest, verified.phones)
      : inArray(entries.emailDigest, verified.emails);
  }
  if (!(await runtime.attempts.take(`${event.id.toLowerCase()}:${userId.toLowerCase()}`))) {
    throw new AppError("rate_limited", "试的次数太多了，过一会儿再来");
  }
  const studentId = eq(entries.studentId, input.student_id ?? "");
  if (input.method === "student") return studentId;
  const secret = input.secret ?? "";
  if (input.method === "link") return eq(entries.linkDigest, sha(secret));
  return and(studentId, eq(entries.codeDigest, sha(secret.toUpperCase())));
}

type Outcome = { state: "awaiting" | "not_found" } | ({ state: "claimed" } & Ownership);

async function existingClaim(tx: Transaction, entryId: string, match: SQL | undefined) {
  if (!match) return true;
  const [verified] = await tx
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.id, entryId), match));
  return Boolean(verified);
}

async function saveClaim(
  tx: Transaction,
  request: Request,
  match: SQL | undefined,
  now: Date,
  state: string | undefined,
): Promise<Outcome> {
  const { event, userId, input } = request;
  const { admits } = await requireMethod(tx, request);
  await assertAvailable(tx, event.id, now, { userId });
  const options = { userId, now, admits, state, method: input.method };
  const mine = await claimedBy(tx, event.id, userId);
  if (mine) {
    if (!(await existingClaim(tx, mine.id, match)))
      return { state: input.method === "student" ? "awaiting" : "not_found" };
    const ownership = await prepareGrant(tx, { entry: mine, ...options, duties: [] });
    return { state: "claimed", ...ownership };
  }
  if (!match) return { state: "not_found" };
  const target = and(eq(entries.eventId, event.id), match)!;
  const candidate = await verifiedCandidate(tx, request, target, now);
  if (!candidate) return { state: input.method === "student" ? "awaiting" : "not_found" };
  return { state: "claimed", ...(await prepareGrant(tx, { ...candidate, ...options })) };
}

async function verifiedCandidate(tx: Transaction, request: Request, target: SQL, now: Date) {
  const { event, userId, input } = request;
  if (input.method === "student") {
    const approved = await approvedStudent(tx, userId, target);
    if (!approved) {
      await requestStudent(tx, event.id, userId, target, now);
      return;
    }
    const duties = approved.entry.duties.filter((duty): duty is "guest" => duty === "guest");
    return { ...approved, duties };
  }
  const found = await tx.select().from(entries).where(target).limit(2);
  const entry = found.length === 1 ? found[0] : undefined;
  if (
    !entry ||
    entry.status === "claimed" ||
    (await isReserved(tx, event.id, now, { entryId: entry.id }))
  )
    return;
  const strong = input.method === "phone" || input.method === "email";
  const duties = entry.duties.filter(
    (duty): duty is Duty => duty === "guest" || duty === "judge" || (strong && duty === "staff"),
  );
  return { entry, duties };
}

export async function lookup(runtime: RosterRuntime, code: string) {
  const event = await eventByCode(runtime, code);
  const config = await settings(runtime.db, event.id);
  const admits = config?.admits ?? true;
  checkPurpose(event, admits);
  return {
    event_id: event.id,
    title: event.title,
    methods: (config?.methods ?? []) as RosterMethod[],
    admits,
  };
}

async function claimOne(runtime: RosterRuntime, request: Request): Promise<RosterClaimResult> {
  const { event, userId } = request;
  const state = await checkApplicant(runtime, event, userId);
  // 先拒绝关闭的方式，避免额外查询用户标识或占用尝试次数。写事务中还会复核一次。
  await requireMethod(runtime.db, request);
  await assertAvailable(runtime.db, event.id, runtime.clock(), { userId });
  const mine = await claimedBy(runtime.db, event.id, userId);
  const needsProof = !mine || !["phone", "email"].includes(request.input.method);
  const match = needsProof ? await proof(runtime, request) : undefined;
  const result = await rosterTransaction(runtime, event.id, (tx) =>
    saveClaim(tx, request, match, runtime.clock(), state),
  );
  if (result.state !== "claimed")
    return {
      state: result.state,
      event_id: event.id,
      admitted: state === "active",
      prefill: null,
      ...(result.state === "awaiting" ? { reference: referenceFor(event.id, userId) } : {}),
    };
  if (result.registrationRequired) {
    throw new AppError("conflict", "核验已通过，请先填完必答题，再确认入场", {
      registration_required: true,
    });
  }
  const admitted = await grant(runtime, state, result);
  return {
    state: "claimed",
    event_id: event.id,
    admitted,
    prefill: result.entry.prefill as RosterPrefill,
  };
}

export async function claim(runtime: RosterRuntime, userId: string, input: RosterClaim) {
  const event = await eventByCode(runtime, input.invite_code);
  return queueClaim(runtime, event.id, userId, () => claimOne(runtime, { event, userId, input }));
}

async function visibleEntry(runtime: RosterRuntime, userId: string, eventId: string) {
  const entry = await rosterTransaction(runtime, eventId, async (tx) => {
    await assertAvailable(tx, eventId, runtime.clock(), { userId });
    const owned = await claimedBy(tx, eventId, userId);
    if (owned) return owned;
    return (await hasApplication(tx, eventId, userId))
      ? { status: "awaiting" as const }
      : undefined;
  });
  if (entry) await memberState(runtime, eventId, userId);
  return entry;
}

export async function mine(runtime: RosterRuntime, userId: string, eventId: string) {
  return queueClaim(runtime, eventId, userId, async () => {
    const entry = await visibleEntry(runtime, userId, eventId);
    return {
      state: entry?.status ?? null,
      prefill: entry?.status === "claimed" ? (entry.prefill as RosterPrefill) : null,
    };
  });
}

/** 本人改过、确认过的资料写进进场资料：只补空着的部分 */
export async function confirm(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  prefill: RosterPrefill,
) {
  return queueClaim(runtime, eventId, userId, async () => {
    const { onboarding } = runtime;

    const entry = await visibleEntry(runtime, userId, eventId);
    if (entry?.status !== "claimed") throw new AppError("not_found", "名单里没有你的资料");
    const stored = (await onboarding.onboarding({ user_id: userId }))
      .profile as Partial<RosterPrefill> | null;
    const keep = <T extends string | string[]>(old: T | undefined, next: T) =>
      old && old.length ? old : next;
    await onboarding.saveOnboarding({
      user_id: userId,
      data: {
        name: keep(stored?.name, prefill.name),
        role: keep(stored?.role, prefill.role),
        skills: keep(stored?.skills, prefill.skills),
        interests: keep(stored?.interests, prefill.interests),
        material: keep(stored?.material, prefill.material),
      },
    });
  });
}

/** 活动结束 30 天后，没人认领的行删掉 */
export async function sweep(runtime: RosterRuntime) {
  const { db, events, clock } = runtime;

  await discardExpiredChecks(db);
  const ids = await db.select({ eventId: rosters.eventId }).from(rosters);
  for (const { eventId } of ids) {
    const { event } = await events.brief({ event_id: eventId });
    const ended = event?.ends_at ? Date.parse(event.ends_at) : null;
    if (ended === null || clock().getTime() - ended < 30 * 24 * 3600 * 1000) continue;
    await db.delete(studentApplications).where(eq(studentApplications.eventId, eventId));
    await db
      .delete(entries)
      .where(
        and(
          eq(entries.eventId, eventId),
          or(ne(entries.status, "claimed"), isNull(entries.claimedBy)),
        ),
      );
  }
}
