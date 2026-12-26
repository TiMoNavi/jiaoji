import {
  matchIntroduce,
  MatchIntroduceArgs,
  UiDirective,
  type InternalApi,
  type TOOL_INTERNAL,
} from "@jiaoji/schema";

type Result = Awaited<ReturnType<InternalApi<typeof TOOL_INTERNAL>["call"]>>;

const draftOnly = MatchIntroduceArgs.strict();

export function permittedInput(tool: string, input: unknown) {
  return tool !== matchIntroduce.name || draftOnly.safeParse(input).success;
}

function draftResult(output: unknown) {
  if (!output || typeof output !== "object" || !("value" in output)) return false;
  const value = output.value;
  if (value && typeof value === "object" && "error" in value) {
    return typeof value.error === "string" && Object.keys(value).length === 1;
  }
  return matchIntroduce.output.strict().safeParse(value).success;
}

/** 卡片只能由负责它的工具提供。介绍只能打开带草稿的详情，不能借它下发其他操作。 */
function permittedCard(tool: string, card: unknown) {
  if (!card || typeof card !== "object") return false;
  const parsed = UiDirective.safeParse({ ...card, directive_id: "pending" });
  if (!parsed.success) return false;
  const { data } = parsed;
  if (data.tool === "ui.open_person") {
    return data.args.intro_draft ? tool === matchIntroduce.name : tool === data.tool;
  }
  return data.tool === tool || (tool === "match.find" && data.tool === "ui.show_people");
}

export function permittedOutput(tool: string, result: Result) {
  if (tool === matchIntroduce.name && !draftResult(result.output)) return false;
  return result.directives.every((card) => permittedCard(tool, card));
}
