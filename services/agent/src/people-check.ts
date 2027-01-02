import type { InternalApi, MATCH_INTERNAL, SseEvent, UiDirective } from "@jiaoji/schema";
import { capabilityOfTool } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { createAgentStore } from "./store";
import { ReviewHistory } from "./people-history";

type Matches = InternalApi<typeof MATCH_INTERNAL>;
export type MatchReview = Pick<Matches, "sessionVisible"> & Partial<Pick<Matches, "skillChart">>;
export interface Review {
  id: string;
  userId: string;
  store: ReturnType<typeof createAgentStore>;
  matches?: MatchReview;
}

export function cardUsers(card: UiDirective): string[] {
  switch (card.tool) {
    case "ui.open_person":
      return [card.args.person.id];
    case "ui.show_skills":
      return card.args.person_id ? [card.args.person_id] : [];
    case "ui.show_people":
    case "ui.compare_people":
      return card.args.people.map(({ id }) => id);
    case "ui.show_shortlist":
      return [
        ...card.args.people.map(({ id }) => id),
        ...card.args.drafts.map(({ person_id }) => person_id),
      ];
    default:
      return [];
  }
}

function expired(): never {
  throw new AppError("forbidden", "这段找人对话已不可用，请回本场重新找人");
}

function unavailable(): never {
  throw new AppError("unavailable", "暂时无法核对推荐权限，请稍后重试");
}

export function confirmCards(
  events: SseEvent[],
  expected: string[] = [],
  required = false,
  scope?: { id: string; eventId: string },
) {
  for (const event of events) {
    if (event.type !== "ui.directive") continue;
    if (event.data.tool === "ui.show_skills") {
      const { args } = event.data;
      if (scope?.id !== args.conversation_id || scope.eventId !== args.event_id) expired();
      // 全场图只是一条引用。不能因此要求一个尚未产生的推荐会话，更不能授予详情权限。
      if (args.kind === "event") continue;
    }
    if (!required && capabilityOfTool(event.data.tool)?.name.startsWith("people.")) expired();
    if (cardUsers(event.data).some((id) => !expected.includes(id))) expired();
  }
}

/** 不从本次回放的游标推断曾推荐过谁。较早的卡可能已过期，后文仍可能谈到这些人。 */
export async function checkPeople(
  { store, matches, id, userId }: Review,
  eventId: string,
  events: SseEvent[] = [],
) {
  if (!matches) unavailable();
  const history = await store.peopleHistory(id, userId, eventId).catch(unavailable);
  const parsed = ReviewHistory.safeParse(history);
  if (!parsed.success) expired();
  const { expected_ids, require_history } = parsed.data;
  confirmCards(events, expected_ids, require_history, { id, eventId });
  const result = await matches
    .sessionVisible({
      user_id: userId,
      event_id: eventId,
      session_id: id,
      expected_ids,
      require_history,
    })
    .catch(unavailable);
  if (result?.visible !== true) expired();
  return expected_ids;
}
