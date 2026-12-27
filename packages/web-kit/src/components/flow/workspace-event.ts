import type { EventSummary } from "@jiaoji/schema";
import { activeEvents, currentEvent, type Session } from "../../lib/session";
import type { ShellPage } from "./shell";

export type AssistantSelection = { eventId: string; userId: string };

type Context = {
  current: ShellPage;
  interview?: { event: EventSummary | null };
  assistant?: AssistantSelection;
};

// 助手正文和侧栏独立加载。两边的用户和场次都对上后才显示本场，避免短暂借用默认场。
export function workspaceEvent(session: Session, { current, interview, assistant }: Context) {
  if (interview) return interview.event;
  if (session.state !== "signed-in") return null;
  if (current !== "find") return currentEvent(session.events);
  if (!assistant || session.account.id !== assistant.userId) return null;
  return activeEvents(session.events).find((event) => event.id === assistant.eventId) ?? null;
}
