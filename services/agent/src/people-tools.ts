import {
  MatchFeedbackArgs,
  MatchGetPersonArgs,
  PersonBrief,
  UiDirective,
  UiShowPeopleArgs,
  type ASSISTANT_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { cardUsers, checkPeople, type Review } from "./people-check";

type ToolOutput = Omit<
  Awaited<ReturnType<InternalApi<typeof ASSISTANT_INTERNAL>["call"]>>,
  "denied"
>;
const briefId = PersonBrief.pick({ id: true });

function expired(): never {
  throw new AppError("forbidden", "请先在本场找人，再查看本次对话中的成员");
}

function targets(tool: string, input: unknown) {
  switch (tool) {
    case "match.get_person":
    case "activity.person":
    case "match.introduce":
    case "ui.open_person":
      return [MatchGetPersonArgs.parse(input).id];
    case "match.ask_about":
    case "match.compare":
    case "ui.show_people":
    case "ui.compare_people":
      return UiShowPeopleArgs.pick({ ids: true }).parse(input).ids;
    case "match.feedback":
      return MatchFeedbackArgs.pick({ ids: true }).parse(input).ids ?? [];
    case "match.find":
    case "match.browse":
    case "ui.show_need":
    case "ui.show_shortlist":
      return [];
    default:
      return expired();
  }
}

function deliveredIds({ output, directives }: ToolOutput) {
  if (!output || typeof output !== "object" || !("value" in output)) expired();
  const value = output.value;
  if (!value || typeof value !== "object") expired();
  if ("error" in value) {
    if (directives.length || Object.keys(value).length !== 1 || typeof value.error !== "string")
      expired();
    return;
  }
  const ids = directives.flatMap((item) => {
    if (!item || typeof item !== "object") expired();
    return cardUsers(UiDirective.parse({ ...item, directive_id: "pending" }));
  });
  if ("people" in value) {
    ids.push(
      ...briefId
        .array()
        .parse(value.people)
        .map((person) => person.id),
    );
  }
  if ("brief" in value) ids.push(briefId.parse(value.brief).id);
  return ids;
}

/** 只有找人和浏览可以带来新成员。详情、比较和活动轨迹不能借已知编号直接查询其他人。 */
export async function preparePeopleTool(
  review: Review,
  eventId: string,
  tool: string,
  input: unknown,
) {
  const prior = await checkPeople(review, eventId);
  const requested = targets(tool, input);
  if (requested.some((id) => !prior.includes(id))) expired();
  const discovery = tool === "match.find" || tool === "match.browse";
  return async (result: ToolOutput) => {
    const outputIds = deliveredIds(result);
    if (outputIds) {
      if (!discovery && outputIds.some((id) => !prior.includes(id))) expired();
      const ids = [...new Set([...requested, ...outputIds])];
      // 即使没有下发卡片，模型后续也可能在文字里提到浏览过的成员。
      await review.store.rememberPeople(review.id, review.userId, eventId, ids);
    }
    const confirmed = await checkPeople(review, eventId);
    if (outputIds?.some((id) => !confirmed.includes(id))) expired();
  };
}
