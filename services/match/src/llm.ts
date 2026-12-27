/**
 * 线上的模型客户端：DeepSeek 官方接口（OpenAI 兼容），默认 V4.1 Flash。
 *
 * - 调用方负责先过 `redactForModel`（联系方式永远不进模型）；这里再做一次兜底，不记录请求和回答内容；
 * - 429 和 5xx 退避重试，其他错误直接抛出；
 * - 用量只按标签累计（token 数），不含任何内容，供成本监控。
 */
import type { ChatFn, ChatRequest } from "./models";
import { redactForModel } from "./safety";

export interface DeepseekOptions {
  apiKey: string;
  /** 默认 https://api.deepseek.com/v1 */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** 每次调用后的用量回调：只含标签和 token 数 */
  onUsage?: (usage: { label: string; model: string; prompt: number; completion: number }) => void;
  retries?: number;
  timeoutMs?: number;
}

function requestBody(req: ChatRequest) {
  return JSON.stringify({
    model: req.model,
    messages: [
      ...(req.system ? [{ role: "system", content: redactForModel(req.system) }] : []),
      { role: "user", content: redactForModel(req.user) },
    ],
    thinking: { type: req.thinking === false ? "disabled" : "enabled" },
    max_tokens: req.maxTokens ?? 8000,
  });
}
async function readCompletion(response: Response, req: ChatRequest, options: DeepseekOptions) {
  const json = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = json.choices?.[0]?.message?.content;
  if (!response.ok || content === undefined) throw new Error(`模型返回 ${response.status}`);
  options.onUsage?.({
    label: req.label,
    model: req.model,
    prompt: json.usage?.prompt_tokens ?? 0,
    completion: json.usage?.completion_tokens ?? 0,
  });
  return {
    content,
    usage: { prompt: json.usage?.prompt_tokens, completion: json.usage?.completion_tokens },
  };
}
export function createDeepseekClient(options: DeepseekOptions): ChatFn {
  const base = (options.baseUrl ?? "https://api.deepseek.com/v1").replace(/\/$/u, "");
  const doFetch = options.fetch ?? fetch;
  const retries = options.retries ?? 4;
  return async function chat(req: ChatRequest) {
    const body = requestBody(req);
    let last = "";
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const response = await doFetch(`${base}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
          },
          body,
          signal: AbortSignal.timeout(options.timeoutMs ?? 90_000),
        });
        if (response.status === 429 || response.status >= 500) {
          last = `HTTP ${response.status}`;
        } else {
          return await readCompletion(response, req, options);
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("模型返回")) throw error;
        last = "网络错误或超时";
      }
      if (attempt < retries)
        await new Promise((r) => setTimeout(r, Math.min(8000, 500 * 2 ** attempt)));
    }
    throw new Error(`模型调用失败：${last}`);
  };
}
