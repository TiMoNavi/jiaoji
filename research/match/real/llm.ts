/**
 * DeepSeek 官方接口的最小客户端，仅供 research/match/real 评测使用（任务 41）。
 *
 * - 思考内容（reasoning_content）单独保存；
 * - 每次调用先查缓存（记录-回放）：同样的请求不再花钱；
 * - 用量累计并有预算上限，超出直接报错；
 * - 缓存、思考内容和用量都写在 MATCH_LOCAL_DIR（默认 ./.local/，被 .gitignore 忽略），不进仓库。
 *
 * 发给模型的内容必须已经遮蔽联系方式（调用方负责，见 safety.redactForModel）。
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type ModelName = "deepseek-flash" | "deepseek-v4-pro";

export interface ChatRequest {
  model: ModelName;
  system?: string;
  user: string;
  /** 是否开启思考，默认开启 */
  thinking?: boolean;
  maxTokens?: number;
  /** 统计用途的标签，例如 "需求生成" */
  label: string;
}

export interface ChatResult {
  content: string;
  reasoning: string;
  usage: { prompt: number; completion: number; reasoning: number };
  cached: boolean;
  seconds: number;
}

export const localDir = () =>
  process.env.MATCH_LOCAL_DIR ?? fileURLToPath(new URL("./.local/", import.meta.url));

const budget = () => Number(process.env.BUDGET_TOKENS ?? 4_000_000);
const spent = { prompt: 0, completion: 0 };
const ledger = new Map<
  string,
  { calls: number; cached: number; prompt: number; completion: number }
>();

export const usageSummary = () => ({
  prompt: spent.prompt,
  completion: spent.completion,
  total: spent.prompt + spent.completion,
  budget: budget(),
  byLabel: Object.fromEntries(ledger),
});

const keyOf = (req: ChatRequest) =>
  createHash("sha256")
    .update(
      JSON.stringify([req.model, req.system ?? "", req.user, req.thinking ?? true, req.maxTokens]),
    )
    .digest("hex");

/** SHOW_THINKING=字数 时，把模型的思考过程（前若干字）打印到 stderr，只用于本机调试 */
function showThinking(req: ChatRequest, reasoning: string) {
  const limit = Number(process.env.SHOW_THINKING ?? 0);
  if (limit > 0 && reasoning && req.label !== "批量评估") {
    console.error(
      `\n[思考 · ${req.model} · ${req.label}] ${reasoning.slice(0, limit).replace(/\s+/g, " ")}…`,
    );
  }
}

export async function chat(req: ChatRequest): Promise<ChatResult> {
  const dir = join(localDir(), "cache");
  const file = join(dir, `${keyOf(req)}.json`);
  const entry = ledger.get(`${req.model} · ${req.label}`) ?? {
    calls: 0,
    cached: 0,
    prompt: 0,
    completion: 0,
  };
  ledger.set(`${req.model} · ${req.label}`, entry);
  entry.calls += 1;
  try {
    const hit = JSON.parse(await readFile(file, "utf8")) as Omit<ChatResult, "cached">;
    entry.cached += 1;
    showThinking(req, hit.reasoning);
    return { ...hit, cached: true };
  } catch {
    /* 没有缓存，继续 */
  }

  if (spent.prompt + spent.completion >= budget()) {
    throw new Error(`已达到预算上限 ${budget()} token，停止调用（BUDGET_TOKENS 可调）`);
  }
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("缺少 DEEPSEEK_API_KEY");

  const body = JSON.stringify({
    model: req.model,
    messages: [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      { role: "user", content: req.user },
    ],
    thinking: { type: req.thinking === false ? "disabled" : "enabled" },
    max_tokens: req.maxTokens ?? 8000,
  });
  let lastError = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const started = Date.now();
    try {
      const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(420_000),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = `HTTP ${response.status}`;
        await new Promise((r) => setTimeout(r, Math.min(60_000, 2000 * 2 ** attempt)));
        continue;
      }
      const json = (await response.json()) as {
        choices?: { message?: { content?: string; reasoning_content?: string } }[];
        usage?: {
          prompt_tokens: number;
          completion_tokens: number;
          completion_tokens_details?: { reasoning_tokens?: number };
        };
        error?: { message?: string };
      };
      if (!response.ok || !json.choices?.[0]) {
        throw new Error(`DeepSeek 返回错误：${response.status} ${json.error?.message ?? ""}`);
      }
      const message = json.choices[0].message ?? {};
      const usage = {
        prompt: json.usage?.prompt_tokens ?? 0,
        completion: json.usage?.completion_tokens ?? 0,
        reasoning: json.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      };
      spent.prompt += usage.prompt;
      spent.completion += usage.completion;
      entry.prompt += usage.prompt;
      entry.completion += usage.completion;
      const result = {
        content: message.content ?? "",
        reasoning: message.reasoning_content ?? "",
        usage,
        seconds: (Date.now() - started) / 1000,
      };
      await mkdir(dir, { recursive: true });
      await writeFile(file, JSON.stringify(result));
      showThinking(req, result.reasoning);
      return { ...result, cached: false };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (lastError.startsWith("DeepSeek 返回错误：4")) break;
      await new Promise((r) => setTimeout(r, Math.min(60_000, 2000 * 2 ** attempt)));
    }
  }
  throw new Error(`调用 ${req.model} 失败：${lastError}`);
}

export { extractJson } from "../../../apps/api/src/match/json";

/** 有限并发地处理一组任务，保持结果顺序 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next;
        next += 1;
        results[i] = await fn(items[i]!, i);
      }
    }),
  );
  return results;
}
