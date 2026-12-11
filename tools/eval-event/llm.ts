/** 调用兼容 OpenAI 的聊天接口，评测和实验台共用。 */
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);

export type ToolCall = { id: string; function: { name: string; arguments: string } };
export type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};
export type ToolDef = { name: string; description: string; inputSchema: unknown };

export async function skill(path: string) {
  const text = await readFile(new URL(path, root), "utf8");
  return text.replace(/^---[\s\S]*?---\s*/, "").trim();
}

async function once(
  api: { base: string; key: string },
  model: string,
  messages: Message[],
  tools?: ToolDef[],
) {
  const response = await fetch(`${api.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${api.key}` },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      ...(tools
        ? {
            tools: tools.map((tool) => ({
              type: "function",
              function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.inputSchema,
              },
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`模型调用失败：${response.status} ${await response.text()}`);
  const data = (await response.json()) as { choices: { message: Message }[] };
  return data.choices[0]!.message;
}

/** 偶发的网络错误、429、5xx 重试几次 */
export async function complete(
  api: { base: string; key: string },
  model: string,
  messages: Message[],
  tools?: ToolDef[],
) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await once(api, model, messages, tools);
    } catch (error) {
      const retryable = !(error instanceof Error) || !/模型调用失败：4(?!29)/.test(error.message);
      if (attempt >= 4 || !retryable) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}
