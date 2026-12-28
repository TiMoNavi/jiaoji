import {
  matchIntroduce,
  MatchIntroduceArgs,
  UiShowSkillsArgs,
  uiShowSkills,
  UiDirective,
  type InternalApi,
  type TOOL_INTERNAL,
} from "@jiaoji/schema";
import type { AssistantRequest } from "./runtime";

type Result = Awaited<ReturnType<InternalApi<typeof TOOL_INTERNAL>["call"]>>;

export function permittedInput(tool: string, input: unknown) {
  if (tool === uiShowSkills.name) {
    const choice = UiShowSkillsArgs.safeParse(input);
    return choice.success && !choice.data.position;
  }
  return tool !== matchIntroduce.name || MatchIntroduceArgs.safeParse(input).success;
}

function singleCard(tool: string, request: AssistantRequest, { output, directives }: Result) {
  if (!output || typeof output !== "object" || !("value" in output)) return false;
  const value = output.value;
  if (value && typeof value === "object" && "error" in value) {
    return !directives.length && typeof value.error === "string" && Object.keys(value).length === 1;
  }
  const [card] = directives;
  if (directives.length !== 1 || !card || typeof card !== "object") return false;
  const parsed = UiDirective.safeParse({ ...card, directive_id: "pending" });
  if (!parsed.success) return false;
  const { data } = parsed;
  if (tool === matchIntroduce.name) {
    const { id } = MatchIntroduceArgs.parse(request.input);
    return (
      matchIntroduce.output.safeParse(value).success &&
      data.tool === "ui.open_person" &&
      data.args.application === true &&
      !data.args.intro_draft &&
      data.args.person.id === id &&
      !!data.args.person.recommendation_id
    );
  }
  const result = uiShowSkills.output.strict().safeParse(value);
  const choice = UiShowSkillsArgs.parse(request.input);
  return (
    result.success &&
    result.data.delivered &&
    data.tool === "ui.show_skills" &&
    data.args.kind === choice.kind &&
    data.args.person_id === choice.person_id &&
    data.args.event_id === request.event_id &&
    data.args.conversation_id === request.owner.conversationId
  );
}

/** 老草稿仅能存在于历史，不能从这轮工具重新交给对话。 */
function permittedCard(tool: string, card: unknown) {
  if (!card || typeof card !== "object") return false;
  const parsed = UiDirective.safeParse({ ...card, directive_id: "pending" });
  if (!parsed.success) return false;
  const { data } = parsed;
  if (data.tool === "ui.open_person") {
    return tool === data.tool && !data.args.application && !data.args.intro_draft;
  }
  if (data.tool === "ui.show_shortlist" && data.args.drafts.length) return false;
  return data.tool === tool || (tool === "match.find" && data.tool === "ui.show_people");
}

export function permittedOutput(tool: string, request: AssistantRequest, result: Result) {
  if (tool === matchIntroduce.name || tool === uiShowSkills.name)
    return singleCard(tool, request, result);
  return result.directives.every((card) => permittedCard(tool, card));
}
