import { isDeepStrictEqual } from "node:util";
import {
  MatchFeedbackArgs,
  MatchGetPersonArgs,
  PersonBrief,
  UiDirective,
  UiShowPeopleArgs,
  UiShowSkillsArgs,
  type ASSISTANT_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { cardUsers, checkPeople, type Review } from "./people-check";
import { chartKey, fetchChart } from "./answers/chart-review";
import { chartEvidence, peopleEvidence } from "./answers";
import type { Evidence } from "./answers/evidence";

type ToolOutput = Omit<
  Awaited<ReturnType<InternalApi<typeof ASSISTANT_INTERNAL>["call"]>>,
  "denied"
>;
const briefId = PersonBrief.pick({ id: true });
const answerPeople = PersonBrief.pick({
  id: true,
  name: true,
  evidence: true,
  tagline: true,
  fit: true,
}).array();

function expired(): never {
  throw new AppError("forbidden", "请先在本场找人，再查看本次对话中的成员");
}

function targets(tool: string, input: unknown) {
  switch (tool) {
    case "ui.show_skills": {
      const { person_id, position } = UiShowSkillsArgs.parse(input);
      if (position) expired();
      return person_id ? [person_id] : [];
    }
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

function checkChart(result: ToolOutput, input: unknown, id: string, eventId: string) {
  const [card] = result.directives;
  if (result.directives.length !== 1 || !card || typeof card !== "object") expired();
  const directive = UiDirective.parse({ ...card, directive_id: "pending" });
  if (directive.tool !== "ui.show_skills") expired();
  const { args } = directive;
  const choice = UiShowSkillsArgs.parse(input);
  if (
    args.conversation_id !== id ||
    args.event_id !== eventId ||
    args.kind !== choice.kind ||
    args.person_id !== choice.person_id
  )
    expired();
  return args;
}

type Proof = { conclusion: Evidence; key?: string };

function findProof({ directives, output }: ToolOutput) {
  if (!output || typeof output !== "object" || !("value" in output)) expired();
  const value = output.value;
  if (!value || typeof value !== "object" || !("people" in value)) expired();
  const people = answerPeople.parse(value.people);
  if (!people.length && !directives.length) return;
  const [card] = directives;
  if (directives.length !== 1 || !card || typeof card !== "object") expired();
  const action = UiDirective.parse({ ...card, directive_id: "pending" });
  if (action.tool !== "ui.show_people") expired();
  const { args } = action;
  // 简卡可单独携带头像，但同批人选、顺序和每个人获准复述的文字必须一致。
  if (!isDeepStrictEqual(answerPeople.parse(args.people), people)) expired();
  if (!args.run_id || !("run_id" in value) || args.run_id !== value.run_id) expired();
  return { conclusion: peopleEvidence(args.people) };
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
    let proof: Proof | undefined;
    if (outputIds) {
      if (!discovery && outputIds.some((id) => !prior.includes(id))) expired();
      if (tool === "ui.show_skills") {
        const ref = checkChart(result, input, review.id, eventId);
        const chart = await fetchChart(review, ref);
        proof = { conclusion: chartEvidence(chart), key: chartKey(chart) };
      } else {
        if (tool === "match.find") proof = findProof(result);
        const ids = [...new Set([...requested, ...outputIds])];
        // 即使没有下发卡片，模型后续也可能在文字里提到浏览过的成员。
        await review.store.rememberPeople(review.id, review.userId, eventId, ids);
      }
    }
    const confirmed = await checkPeople(review, eventId);
    if (outputIds?.some((id) => !confirmed.includes(id))) expired();
    return proof;
  };
}
