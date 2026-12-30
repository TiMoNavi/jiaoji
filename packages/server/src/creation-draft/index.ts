import { CreationDraftInput, type DraftDescription } from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import { creationPrompt, creationSpec, type CreationReferences } from "./prompt";
import { verifyCreation } from "./verify";
import type { VerifiedChoices } from "./selection";

export { creationSpec, type CreationReferences };
export { confirmedStatement, privateStatement } from "./verify";
export type CreationUsage = { id: string; model: string; prompt: number; completion: number };
export type CreationOptions = {
  key: string;
  baseUrl: string;
  model: string;
  fetch?: typeof fetch;
  onUsage?: (usage: CreationUsage) => void;
};

export type CreationChecks = {
  /** 兼容要求必含某项文案的原有表单。未核实的内容仍不能返回。 */
  requireText?: readonly string[];
  /** 仅可信宿主可传，不能从 HTTP 请求或普通参考资料中取得。 */
  verifiedFacts?: VerifiedChoices;
  signal?: AbortSignal;
  beforeAttempt?: () => Promise<() => Promise<void>>;
  afterAttempt?: () => Promise<void>;
};

type Reply = {
  choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
};
const count = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const failed = () => new AppError("upstream_failed", "AI 这次没写出来，可以重试或直接自己填");

function extract(reply: Reply, options: CreationOptions, id: string) {
  const usage = {
    id,
    model: options.model,
    prompt: count(reply.usage?.prompt_tokens),
    completion: count(reply.usage?.completion_tokens),
  };
  if (options.onUsage) options.onUsage(usage);
  else console.info("一次性起草用量", usage);
  const answer = reply.choices?.[0];
  const text = answer?.message?.content;
  if (typeof text !== "string" || (answer?.finish_reason && answer.finish_reason !== "stop"))
    throw failed();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function complete(options: CreationOptions, id: string, body: string, signal: AbortSignal) {
  const { key, baseUrl, fetch: request = fetch } = options;
  try {
    const response = await request(baseUrl.replace(/\/$/u, "") + "/chat/completions", {
      method: "POST",
      redirect: "error",
      body,
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    });
    if (!response.ok) throw failed();
    return extract((await response.json()) as Reply, options, id);
  } catch {
    throw failed();
  }
}

function body(
  options: CreationOptions,
  spec: DraftDescription,
  input: CreationDraftInput,
  references: CreationReferences,
  requireText?: readonly string[],
) {
  return JSON.stringify({
    model: options.model,
    messages: creationPrompt(spec, input, references, requireText),
    thinking: { type: "disabled" },
    response_format: { type: "json_object" },
    max_tokens: 1200,
    stream: false,
  });
}

/** 按每次 10 分预留。压住输入字节和输出上限，模型或计费方式变化后须先重新核算。 */
function checkBudget(
  spec: DraftDescription,
  options: CreationOptions,
  payload: string,
  checks: CreationChecks,
) {
  if (spec.host !== "automation") return;
  if (
    !checks.beforeAttempt ||
    !checks.afterAttempt ||
    options.model !== "deepseek-flash" ||
    Buffer.byteLength(payload) > 24000
  )
    throw new AppError("unavailable", "暂时不能确认这次起草的费用，可以自己填写。");
}

/** 单次建议，无工具、对话历史和写操作。只对未通过结构核对的结果重试一次。 */
export function createCreationDrafter(options: CreationOptions) {
  return async (
    raw: CreationDraftInput,
    references: CreationReferences = {},
    checks: CreationChecks = {},
  ) => {
    const input = CreationDraftInput.parse(raw);
    const spec = creationSpec(input, checks.verifiedFacts);
    const payload = body(options, spec, input, references, checks.requireText);
    checkBudget(spec, options, payload, checks);
    const timeout = AbortSignal.timeout(39000);
    const signal = checks.signal ? AbortSignal.any([checks.signal, timeout]) : timeout;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw failed();
      const release = await checks.beforeAttempt?.();
      let candidate: unknown;
      try {
        if (signal.aborted) throw failed();
        candidate = await complete(options, spec.id, payload, signal);
      } finally {
        await release?.();
      }
      await checks.afterAttempt?.();
      if (signal.aborted) throw failed();
      const result = spec.selection
        ? spec.selection.verify(candidate)
        : verifyCreation(spec, input.idea, candidate, checks.requireText);
      if (result) return result;
    }
    throw failed();
  };
}
