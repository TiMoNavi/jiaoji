import type { ResolvedAssistant, SkillChartRef, SseEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { AssistantApi } from "./gateway";
import type { ProfileSelection } from "./interview-materials";
import { interviewLink, profileSession } from "./session-profile";
import { checkPeople, confirmCards, type Review } from "./people-check";
import type { ConversationModule } from "./store";
import { chartEnabled, restoreChartReplies, type Recorded } from "./answers/chart-review";

type AssistantModule = "people" | "activity";
export interface Session extends Review {
  assistants?: AssistantApi;
  profiles?: ProfileSelection;
  account: () => Promise<string | null>;
  expectedEventId?: string;
}
export type Recheck = (events?: SseEvent[]) => Promise<ResolvedAssistant | void>;

function isAssistant(module?: string): module is AssistantModule {
  return module === "people" || module === "activity";
}

function denied(message?: string): never {
  throw new AppError("forbidden", message ?? "活动或助手权限已变化，请回到本场活动重新打开助手");
}

type Scope = Session & { selectedEventId?: string };

async function scoped(session: Session): Promise<Scope> {
  const { store, id, userId, expectedEventId } = session;
  const saved = await store.assistantScope(id, userId);
  if (saved && (!saved.eventId || (expectedEventId && saved.eventId !== expectedEventId))) denied();
  // 已有会话沿用建立时的选场方式。不能通过省略字段把已选活动切回默认场。
  const selectedEventId = saved
    ? saved.selected
      ? (saved.eventId ?? undefined)
      : undefined
    : expectedEventId;
  return { ...session, selectedEventId };
}

async function resolve(session: Scope, purpose: AssistantModule, review: boolean) {
  const { assistants, userId, selectedEventId } = session;
  if (!assistants) throw new AppError("unavailable", "暂时无法确认助手权限，请稍后重试");
  const { assistant } = await assistants
    .resolve({
      user_id: userId,
      preset: "people",
      purpose,
      ...(selectedEventId ? { event_id: selectedEventId } : {}),
    })
    .catch(() => {
      throw new AppError("unavailable", "暂时无法确认助手权限，请稍后重试");
    });
  const { event_id, revision } = assistant;
  if (!event_id || !revision || (review ? !assistant.reviewable : !assistant.enabled)) {
    denied(assistant.denied === "请先发布画像，再来找人" ? assistant.denied : undefined);
  }
  if ((assistant.purpose ?? "people") !== purpose) denied();
  if (selectedEventId && (event_id !== selectedEventId || !assistant.selected_event)) denied();
  if (!selectedEventId && assistant.selected_event) denied();
  if (session.expectedEventId && event_id !== session.expectedEventId) {
    denied("你已切换活动，请回本场重新打开助手");
  }
  return { assistant, link: { eventId: event_id, revision, selected: assistant.selected_event } };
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

/** 读图时重新核对当前会话、入场和能力。活动问答的受限授权不能被图表提升。 */
export async function authorizeChart(session: Session, chart: SkillChartRef) {
  if ((await identify(session)) !== "people" || chart.conversation_id !== session.id) denied();
  const target = await scoped({ ...session, expectedEventId: chart.event_id });
  const { assistant, link } = await resolve(target, "people", false);
  const { store, id, userId } = session;
  if (!assistant.tools.includes("match.find") || !assistant.tools.includes("ui.show_skills"))
    denied();
  if (!(await store.matches(id, userId, "people", link))) denied();
  const prior = await checkPeople(target, link.eventId);
  if (chart.person_id && !prior.includes(chart.person_id)) denied();
  await sameAccount(session);
}

function verifyAgain(session: Session, module: AssistantModule, review: boolean): Recheck {
  return async (events?: Recorded[]) => {
    const assistant = await authorized(session, module, review, undefined, events);
    if (module === "people" && events?.some((item) => item.chartReply)) {
      const allowed = chartEnabled(assistant);
      await restoreChartReplies(session, assistant, events);
      const confirmed = await authorized(session, module, review, undefined, events);
      if (allowed && !chartEnabled(confirmed)) denied();
    }
    await sameAccount(session);
    return assistant;
  };
}

/** 用数据库里的入口和活动校验。客户端不能靠换入口或不传 module 来改用其他授权。 */
export async function submitSession(session: Session, asked?: ConversationModule) {
  const { store, id, userId } = session;
  const target = isAssistant(asked) ? await scoped(session) : session;
  const initial = isAssistant(asked) ? await resolve(target, asked, false) : undefined;
  const profile = asked === "profile" ? await interviewLink(session) : undefined;
  // 携带场次但省略入口时只允许续接原会话，不能新建默认的画像访谈。
  if (asked || !session.expectedEventId)
    await store.create(id, userId, asked, initial?.link ?? profile);
  const module = await identify(session);
  if (
    asked &&
    asked !== module &&
    (isAssistant(asked) || isAssistant(module) || module === "profile" || session.expectedEventId)
  )
    denied();
  if (module === "profile") {
    const { recheck, interviewAdmission } = await profileSession(session);
    return { module, recheck, interviewAdmission };
  }
  if (!isAssistant(module)) {
    if (!asked && session.expectedEventId) denied();
    return { module };
  }
  const bound = initial ? target : await scoped(session);
  const assistant = await authorized(bound, module, false, initial);
  const recheck = verifyAgain(bound, module, false);
  return { module, assistant, recheck, matches: session.matches };
}

export async function reviewSession(session: Session) {
  const module = await identify(session);
  if (module === "profile") return profileSession(session);
  if (!isAssistant(module)) return;
  const target = await scoped(session);
  const assistant = await authorized(target, module, true);
  const access = async () => {
    await sameAccount(session);
    return { user_id: session.userId, event_id: assistant.event_id, module, reviewable: true };
  };
  return { access, recheck: verifyAgain(target, module, true) };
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
