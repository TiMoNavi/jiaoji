import type { ResolvedAssistant, SseEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { AssistantApi } from "./gateway";
import { checkPeople, confirmCards, type Review } from "./people-check";
import type { ConversationModule } from "./store";

type AssistantModule = "people" | "activity";
export interface Session extends Review {
  assistants?: AssistantApi;
  account: () => Promise<string | null>;
  expectedEventId?: string;
}
export type Recheck = (events?: SseEvent[]) => Promise<ResolvedAssistant>;

function isAssistant(module?: string): module is AssistantModule {
  return module === "people" || module === "activity";
}

function denied(message?: string): never {
  throw new AppError("forbidden", message ?? "活动或助手权限已变化，请回到本场活动重新打开助手");
}

async function resolve(session: Session, purpose: AssistantModule, review: boolean) {
  const { assistants, userId } = session;
  if (!assistants) throw new AppError("unavailable", "暂时无法确认助手权限，请稍后重试");
  const { assistant } = await assistants
    .resolve({ user_id: userId, preset: "people", purpose })
    .catch(() => {
      throw new AppError("unavailable", "暂时无法确认助手权限，请稍后重试");
    });
  const { event_id, revision } = assistant;
  if (!event_id || !revision || (review ? !assistant.reviewable : !assistant.enabled)) {
    denied(assistant.denied === "请先发布画像，再来找人" ? assistant.denied : undefined);
  }
  if ((assistant.purpose ?? "people") !== purpose) denied();
  if (session.expectedEventId && event_id !== session.expectedEventId) {
    denied("你已切换活动，请回本场重新打开助手");
  }
  return { assistant, link: { eventId: event_id, revision } };
}

async function identify(session: Session) {
  const { store, id, userId } = session;
  if ((await store.owner(id)) !== userId) throw new AppError("not_found", "找不到此对话");
  return store.module(id);
}

async function authorized(
  session: Session,
  module: AssistantModule,
  review: boolean,
  first?: Awaited<ReturnType<typeof resolve>>,
  events?: SseEvent[],
) {
  const { store, id, userId } = session;
  const { assistant, link } = first ?? (await resolve(session, module, review));
  if (!(await store.matches(id, userId, module, link))) denied();
  if (module === "people") await checkPeople(session, link.eventId, events);
  else if (events) confirmCards(events);
  return assistant;
}

async function sameAccount(session: Session) {
  if ((await session.account()) !== session.userId) denied("登录状态已变化，请重新登录");
}

function verifyAgain(session: Session, module: AssistantModule, review: boolean): Recheck {
  return async (events) => {
    const assistant = await authorized(session, module, review, undefined, events);
    await sameAccount(session);
    return assistant;
  };
}

/** 用数据库里的入口和活动校验。客户端不能靠换入口或不传 module 来改用其他授权。 */
export async function submitSession(session: Session, asked?: ConversationModule) {
  const { store, id, userId } = session;
  const initial = isAssistant(asked) ? await resolve(session, asked, false) : undefined;
  // 携带场次但省略入口时只允许续接原会话，不能新建默认的画像访谈。
  if (asked || !session.expectedEventId) await store.create(id, userId, asked, initial?.link);
  const module = await identify(session);
  if (asked && asked !== module && (isAssistant(asked) || isAssistant(module))) denied();
  if (!isAssistant(module)) {
    if (!asked && session.expectedEventId) denied();
    return { module };
  }
  const assistant = await authorized(session, module, false, initial);
  const recheck = verifyAgain(session, module, false);
  return { module, assistant, recheck };
}

export async function reviewSession(session: Session) {
  const module = await identify(session);
  if (!isAssistant(module)) return;
  const assistant = await authorized(session, module, true);
  const access = async () => {
    await sameAccount(session);
    return { user_id: session.userId, event_id: assistant.event_id, module, reviewable: true };
  };
  return { access, recheck: verifyAgain(session, module, true) };
}

/** 已开始发送事件时 HTTP 状态不能再变。出错即中止本次传输，避免泄漏历史。 */
export async function streamFailure(recheck: Recheck, events: SseEvent[]) {
  try {
    await recheck(events);
    return null;
  } catch (error) {
    const denied = error instanceof AppError && error.code === "forbidden";
    return {
      code: denied ? "forbidden" : "unavailable",
      message: denied ? error.message : "暂时无法确认助手权限，请稍后重试",
      retryable: !denied,
    };
  }
}
