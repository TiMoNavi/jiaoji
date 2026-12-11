/** 办活动对话里的选项卡工具（评测和实验台用）。正式的 ui.ask_choice 由任务 14/22 定型。 */
import type { ToolDef } from "./llm";

export const askTool: ToolDef = {
  name: "ui_ask_choice",
  description:
    "在对话里发选项卡，问主办方 1–3 个问题，每个问题 2–4 个你猜的具体选项，推荐的放第一个。主办方点选后的内容会作为他的下一条消息回来。",
  inputSchema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        items: {
          type: "object",
          properties: {
            question: { type: "string" },
            options: {
              type: "array",
              items: {
                type: "object",
                properties: { label: { type: "string" } },
                required: ["label"],
              },
            },
          },
          required: ["question", "options"],
        },
      },
    },
    required: ["questions"],
  },
};

/** 选项卡在评测里变成文字，给模拟主办方看 */
export function renderCard(input: unknown) {
  const questions =
    (input as { questions?: { question?: string; options?: { label?: string }[] }[] }).questions ??
    [];
  return questions
    .map(
      (item) =>
        `【选项卡】${item.question ?? ""}（${(item.options ?? []).map((o) => o.label).join(" / ")}，也可以自己说）`,
    )
    .join("\n");
}
