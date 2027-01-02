/** AI 填表和活动回顾。都是一次出结果的小任务，提示词在 skills 里，结果由本人核对后才生效。 */
import { readFile } from "node:fs/promises";
import { defaultEventKind, EventSuggestion, eventTemplate } from "@jiaoji/schema";
import { AppError, draftJson, type CreationOptions } from "@jiaoji/server";
import { eventFill, intakePrompt, modelIdea } from "./autofill";
import { draftRecap, type RecapDrafter } from "./recap";

export type EventDrafter = ((idea: string, signal?: AbortSignal) => Promise<EventSuggestion>) & {
  recap?: RecapDrafter;
};
type DrafterOptions = Omit<CreationOptions, "fetch"> & {
  request?: typeof fetch;
  clock?: () => Date;
};

async function instruction(skill: string) {
  const text = await readFile(
    new URL(`../../../skills/${skill}/SKILL.md`, import.meta.url),
    "utf8",
  );
  return text.replace(/^---[\s\S]*?\n---\n/u, "").trim();
}

export function createModelDrafter({ request, clock, ...model }: DrafterOptions) {
  const options = { ...model, fetch: request };
  async function write(idea: string, signal?: AbortSignal) {
    const now = clock?.() ?? new Date();
    const input = intakePrompt(modelIdea(idea), now);
    const system = await instruction("jiaoji-event-intake");
    const fill = eventFill(await draftJson(options, { id: "event", system, input }, signal), now);
    if (!Object.keys(fill).length)
      throw new AppError("upstream_failed", "这句话里没听出要填什么，可以说具体一点或直接自己填");
    // 老接口还要完整的文案字段，只带上已经填好的，不另外编。
    return EventSuggestion.parse({
      fill,
      title: fill.title ?? "",
      subtitle: "",
      description: fill.description ?? "",
      audience: "",
      keywords: [],
      kind: fill.template_id ? eventTemplate(fill.template_id).kind : defaultEventKind,
    });
  }
  const recap: RecapDrafter = (facts, checks) =>
    draftRecap(facts, async (input) => {
      const system = await instruction("jiaoji-recap-writer");
      const release = await checks?.beforeAttempt?.();
      try {
        return await draftJson(
          options,
          { id: "event_recap", system, input, thinking: true, tokens: 3000 },
          checks?.signal,
        );
      } finally {
        await release?.();
        await checks?.afterAttempt?.();
      }
    });
  return Object.assign(write, { recap });
}

export function createDrafterFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): EventDrafter | undefined {
  const key = env.EVENT_DRAFT_API_KEY ?? env.DEEPSEEK_API_KEY;
  if (!key?.trim()) return undefined;
  return createModelDrafter({
    key,
    baseUrl: env.EVENT_DRAFT_BASE_URL ?? "https://api.deepseek.com/v1",
    model: env.EVENT_DRAFT_MODEL ?? "deepseek-flash",
  });
}
