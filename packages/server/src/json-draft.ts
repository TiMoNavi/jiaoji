import { AppError } from "@jiaoji/service-kit";
import type { CreationOptions } from "./creation-draft";

export type JsonDraft = {
  id: string;
  system: string;
  input: object;
  tokens?: number;
  /** 写整段文字时先想再写，填表不用 */
  thinking?: boolean;
};

const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
const failed = () => new AppError("upstream_failed", "AI 这次没写出来，可以重试或直接自己填");

function jsonRequest(model: string, { system, input, tokens, thinking }: JsonDraft) {
  return JSON.stringify({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: JSON.stringify(input) },
    ],
    thinking: { type: thinking ? "enabled" : "disabled" },
    response_format: { type: "json_object" },
    max_tokens: tokens ?? 600,
    stream: false,
  });
}

/**
 * 一次出结果、没有工具和历史的小任务。提示词放在 skills 里，结果由调用的服务核对。
 * 提示词里必须出现 JSON 这个词，否则 DeepSeek 会拒绝 json_object 格式。
 */
export async function draftJson(options: CreationOptions, task: JsonDraft, signal?: AbortSignal) {
  const { key, baseUrl, model, fetch: request = fetch, onUsage } = options;
  const limit = AbortSignal.timeout(25_000);
  try {
    const response = await request(baseUrl.replace(/\/$/u, "") + "/chat/completions", {
      method: "POST",
      redirect: "error",
      body: jsonRequest(model, task),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    if (!response.ok) throw failed();
    const reply = (await response.json()) as {
      choices?: { message?: { content?: unknown }; finish_reason?: string }[];
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
    };
    const usage = {
      id: task.id,
      model,
      prompt: count(reply.usage?.prompt_tokens),
      completion: count(reply.usage?.completion_tokens),
    };
    if (onUsage) onUsage(usage);
    else console.info("一次性起草用量", usage);
    const [answer] = reply.choices ?? [];
    const text = answer?.message?.content;
    if (typeof text !== "string" || (answer?.finish_reason && answer.finish_reason !== "stop"))
      throw failed();
    return JSON.parse(text) as unknown;
  } catch {
    throw failed();
  }
}
