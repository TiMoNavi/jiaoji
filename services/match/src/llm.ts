/**
 * 线上的模型客户端：DeepSeek 官方接口（OpenAI 兼容），默认 V4.1 Flash。
 *
 * - 调用方负责先过 `redactForModel`（联系方式永远不进模型）；这里再做一次兜底，不记录请求和回答内容；
 * - 主评遇到 429 或 5xx 退避重试，补评只发一次；
 * - 用量只按标签累计（token 数），不含任何内容，供成本监控。
 */
import type { ChatFn, ChatRequest } from "./models";
import { redactForModel } from "./safety";

// 只标记模型客户端的传输异常、限流或服务暂不可用。外层权限读取和用量记录也会超时，不能被一并降级。
export class ModelTransportError extends Error {}
class RejectedCompletion extends Error {}

// 只从第一个可选请求开始计时。首要角度不持有该信号，耗时多久都要评完整个名单。
export class SupplementTimer {
  private readonly controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;

  get signal() {
    this.timer ??= setTimeout(
      () => this.controller.abort(new ModelTransportError("补评超时")),
      12_000,
    );
    return this.controller.signal;
  }

  get expired() {
    return this.controller.signal.aborted;
  }

  cancel() {
    this.controller.abort(new ModelTransportError("补评已结束"));
  }

  close() {
    clearTimeout(this.timer);
  }
}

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
async function readCompletion(response: Response) {
  const json = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = json?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new RejectedCompletion("模型没有返回正文");
  return {
    content,
    usage: { prompt: json.usage?.prompt_tokens, completion: json.usage?.completion_tokens },
  };
}
function requestOptions(
  options: DeepseekOptions,
  body: string,
  deadline?: AbortSignal,
): RequestInit {
  const request = AbortSignal.timeout(options.timeoutMs ?? 90_000);
  return {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body,
    signal: deadline ? AbortSignal.any([request, deadline]) : request,
  };
}

export function createDeepseekClient(options: DeepseekOptions): ChatFn {
  const base = (options.baseUrl ?? "https://api.deepseek.com/v1").replace(/\/$/u, "");
  const doFetch = options.fetch ?? fetch;
  return async function chat(req: ChatRequest) {
    const deadline = req.supplementSignal ?? req.presentationSignal;
    const retries = deadline ? 0 : (options.retries ?? 4);
    const body = requestBody(req);
    let last = new Error("模型调用失败");
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      let result: Awaited<ReturnType<typeof readCompletion>> | undefined;
      const init = requestOptions(options, body, deadline);
      try {
        init.signal?.throwIfAborted();
        const response = await doFetch(`${base}/chat/completions`, init);
        if (response.status === 429 || response.status >= 500) {
          last = new ModelTransportError(`模型调用失败，HTTP ${response.status}`);
        } else {
          if (!response.ok) throw new RejectedCompletion(`模型返回 ${response.status}`);
          result = await readCompletion(response);
        }
      } catch (error) {
        if (error instanceof RejectedCompletion) throw error;
        last =
          error instanceof SyntaxError
            ? new Error("模型响应格式有误")
            : new ModelTransportError("模型网络错误或超时");
      }
      if (result) {
        const { prompt = 0, completion = 0 } = result.usage;
        options.onUsage?.({ label: req.label, model: req.model, prompt, completion });
        return result;
      }
      if (attempt < retries)
        await new Promise((r) => setTimeout(r, Math.min(8000, 500 * 2 ** attempt)));
    }
    throw last;
  };
}
