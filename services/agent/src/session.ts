import type { ResolvedAssistant } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { AssistantApi } from "./gateway";
import type { createAgentStore, ConversationModule } from "./store";

type AssistantModule = "people" | "activity";
type Store = ReturnType<typeof createAgentStore>;

export interface Session {
  store: Store;
  assistants?: AssistantApi;
  id: string;
  userId: string;
}

function isAssistant(module?: string): module is AssistantModule {
  return module === "people" || module === "activity";
}

function denied(message?: string): never {
  throw new AppError("forbidden", message ?? "活动或助手权限已变化，请回到本场活动重新打开助手");
}

async function resolve(session: Session, purpose: AssistantModule, review: boolean) {
  const { assistants, userId } = session;
  if (!assistants) throw new AppError("unavailable", "暂时无法确认助手权限，请稍后重试");
  const { assistant } = await assistants.resolve({ user_id: userId, preset: "people", purpose });
  const { event_id, revision } = assistant;
  if (!event_id || !revision || (review ? !assistant.reviewable : !assistant.enabled)) {
    denied(assistant.denied);
  }
  if ((assistant.purpose ?? "people") !== purpose) denied();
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
) {
  const { store, id, userId } = session;
  const { assistant, link } = first ?? (await resolve(session, module, review));
  if (!(await store.matches(id, userId, module, link))) denied();
  return assistant;
}

/** 用数据库里的入口和活动校验。客户端不能靠换入口或不传 module 来改用其他授权。 */
export async function submitSession(session: Session, asked?: ConversationModule) {
  const { store, id, userId } = session;
  const initial = isAssistant(asked) ? await resolve(session, asked, false) : undefined;
  await store.create(id, userId, asked, initial?.link);
  const module = await identify(session);
  if (asked && asked !== module && (isAssistant(asked) || isAssistant(module))) denied();
  if (!isAssistant(module)) return { module };
  const assistant = await authorized(session, module, false, initial);
  const recheck = () => authorized(session, module, false);
  return { module, assistant, recheck };
}

export async function reviewSession(session: Session) {
  const module = await identify(session);
  if (!isAssistant(module)) return;
  const recheck = () => authorized(session, module, true);
  await recheck();
  return recheck;
}

/** 已开始发送事件时 HTTP 状态不能再变。出错即中止本次传输，避免泄漏历史。 */
export async function streamFailure(recheck: () => Promise<ResolvedAssistant>) {
  try {
    await recheck();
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
