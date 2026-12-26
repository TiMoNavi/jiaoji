/** 人工发起的联系方式交换请求。AI 只起草来意，不具备发送请求的工具。 */
import type { SIGNUP_INTERNAL, IDENTITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import { contactGrants } from "./db";
import type { Db } from "@jiaoji/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { AppError, httpGuards } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { createSealer } from "./seal";
import { readInbox } from "./inbox";

const requestInput = z.object({
  target_id: z.string().uuid(),
  message: z.string().trim().min(1).max(500),
});

type Writer = ReturnType<typeof httpGuards>["writer"];
type MemberServices = {
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "sharedEvent">;
};

function registerDecision(api: Parameters<ApiModule>[0], db: Db, writer: Writer) {
  api.patch("/contacts/requests/:id", async (c) => {
    const userId = await writer(c);
    const id = z.string().uuid().safeParse(c.req.param("id"));
    if (!id.success) throw new AppError("not_found", "找不到这条请求");
    const input = z
      .object({ decision: z.enum(["accepted", "ignored"]) })
      .safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      throw new AppError("validation_failed", "请选择同意或忽略", input.error.issues);
    const [grant] = await db
      .select()
      .from(contactGrants)
      .where(and(eq(contactGrants.id, id.data), eq(contactGrants.targetId, userId)))
      .limit(1);
    if (!grant) throw new AppError("not_found", "找不到这条请求");
    if (grant.status !== "pending") throw new AppError("conflict", "这条请求已经处理过了");
    await db
      .update(contactGrants)
      .set({ status: input.data.decision, decidedAt: new Date() })
      .where(eq(contactGrants.id, id.data));
    return c.json({ id: id.data, status: input.data.decision });
  });
}

async function activeRequest(db: Db, requesterId: string, targetId: string) {
  const pair = await db
    .select()
    .from(contactGrants)
    .where(and(eq(contactGrants.requesterId, requesterId), eq(contactGrants.targetId, targetId)))
    .limit(1);
  return pair.find((row) => row.status === "pending" || row.status === "accepted");
}

async function checkReverseRequest(db: Db, requesterId: string, targetId: string) {
  const reverse = await db
    .select()
    .from(contactGrants)
    .where(
      and(
        eq(contactGrants.requesterId, targetId),
        eq(contactGrants.targetId, requesterId),
        eq(contactGrants.status, "pending"),
      ),
    )
    .limit(1);
  if (reverse[0]) throw new AppError("conflict", "对方已向你发出请求，请在收件箱中处理");
}

async function sharedEvent(
  { identity, signups }: MemberServices,
  requesterId: string,
  targetId: string,
) {
  if (targetId === requesterId) throw new AppError("bad_request", "不能向自己发送介绍请求");

  const target = (await identity.cards({ ids: [targetId] })).cards[0];
  if (!target || target.status !== "active") throw new AppError("not_found", "找不到这位成员");

  const { event_id: eventId } = await signups.sharedEvent({ a: requesterId, b: targetId });
  if (!eventId) throw new AppError("forbidden", "只有同场活动成员可以发送介绍请求");
  return eventId;
}

function registerRequest(
  api: Parameters<ApiModule>[0],
  db: Db,
  writer: Writer,
  services: MemberServices,
) {
  api.post("/contacts/requests", async (c) => {
    const requesterId = await writer(c);
    const input = requestInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      throw new AppError("validation_failed", "请检查介绍内容", input.error.issues);
    const { target_id: targetId, message } = input.data;
    const eventId = await sharedEvent(services, requesterId, targetId);
    const active = await activeRequest(db, requesterId, targetId);
    if (active) {
      c.header("Cache-Control", "no-store");
      return c.json({ id: active.id, status: active.status, already_sent: true });
    }
    await checkReverseRequest(db, requesterId, targetId);
    const [grant] = await db
      .insert(contactGrants)
      .values({
        requesterId,
        targetId,
        eventId,
        message,
        via: "request",
        status: "pending",
      })
      .returning({ id: contactGrants.id });
    c.header("Cache-Control", "no-store");
    return c.json({ id: grant!.id, status: "pending", already_sent: false }, 201);
  });
}

/** 发送介绍请求。忽略请求也只能在收件箱里由收件人操作。 */
export function createContactModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  contactKey: string,
  { identity, signups }: MemberServices,
): ApiModule {
  const sealer = createSealer(contactKey);
  const { signedIn, writer } = httpGuards(authenticate, origin);
  return (api) => {
    api.get("/contacts/inbox", async (c) => {
      c.header("Cache-Control", "private, no-store");
      const userId = await signedIn(c);
      return c.json(await readInbox(db, identity, sealer, userId));
    });
    registerDecision(api, db, writer);
    registerRequest(api, db, writer, { identity, signups });
  };
}
