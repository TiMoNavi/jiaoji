/** 评测里的选项卡：就是正式的 ui.ask_choice（契约在 packages/schema/src/mcp/ui.ts），一个问题一张卡。 */
import { toJsonSchema, toMcpToolName, uiAskChoice } from "../../packages/schema/src/index";
import type { ToolDef } from "./llm";

export const askTool: ToolDef = {
  name: toMcpToolName(uiAskChoice.name),
  description: uiAskChoice.description,
  inputSchema: { ...toJsonSchema(uiAskChoice.input, "input"), type: "object" },
};

type Card = { question?: string; options?: { label?: string }[] };

/** 选项卡在评测里变成文字，给模拟主办方看 */
export function renderCards(cards: Card[]) {
  return cards
    .map(
      (card) =>
        `【选项卡】${card.question ?? ""}（${(card.options ?? []).map((o) => o.label).join(" / ")}，也可以自己说）`,
    )
    .join("\n");
}
