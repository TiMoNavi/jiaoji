import { readFile } from "node:fs/promises";
import { AppError } from "@jiaoji/server";
import type { DraftOptions, DraftTask } from "./types";

type ModelOptions = Pick<DraftOptions, "env" | "fetch" | "onUsage">;
type ModelTask = Pick<DraftTask<unknown>, "kind" | "skill" | "tokens" | "fallback">;

const model = "deepseek-flash";
const endpoint = "https://api.deepseek.com/v1/chat/completions";

function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

async function result(reply: Response, options: ModelOptions, task: ModelTask) {
  if (!reply.ok) throw new Error("模型暂不可用");
  const body = (await reply.json()) as {
    choices?: { message?: { content?: unknown }; finish_reason?: string }[];
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  };
  const usage = {
    kind: task.kind,
    model,
    prompt: count(body.usage?.prompt_tokens),
    completion: count(body.usage?.completion_tokens),
  };
  if (options.onUsage) options.onUsage(usage);
  else console.info("独立起草用量", usage);
  const first = body.choices?.[0];
  const text = first?.message?.content;
  if (typeof text !== "string" || (first?.finish_reason && first.finish_reason !== "stop"))
    throw new Error("起草中断");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // 模型有正常回复但没有按约定返回 JSON，也算本次核对未通过。
    return null;
  }
}

export async function complete(
  options: ModelOptions,
  task: ModelTask,
  prompt: object,
  owner: AbortSignal,
) {
  const key = options.env.DEEPSEEK_API_KEY?.trim();
  if (!key) throw new AppError("unavailable", "暂未开通起草。" + task.fallback);
  const signal = AbortSignal.any([owner, AbortSignal.timeout(12_000)]);
  const path = new URL("../../../../skills/" + task.skill + "/SKILL.md", import.meta.url);
  const instruction = await readFile(path, { encoding: "utf8", signal });
  if (!instruction.trim()) throw new Error("起草说明缺失");
  signal.throwIfAborted();
  const reply = await (options.fetch ?? fetch)(endpoint, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model,
      thinking: { type: "disabled" },
      max_tokens: task.tokens,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: instruction },
        { role: "user", content: JSON.stringify(prompt) },
      ],
    }),
  });
  return result(reply, options, task);
}
