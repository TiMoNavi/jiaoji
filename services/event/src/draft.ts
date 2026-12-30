/** 老接口继续只给文案，模板是否采用、何时保存和发布仍由主办方决定。 */
import { EventSuggestion, type CreationDraft } from "@jiaoji/schema";
import { createCreationDrafter, type CreationOptions } from "@jiaoji/server";

export type EventDrafter = (idea: string) => Promise<EventSuggestion>;

function suggestion(draft: CreationDraft) {
  const values = new Map(draft.fields.map(({ key, value }) => [key, value]));
  const field = (key: string) => values.get(key) ?? "";
  const keywords = field("keywords")
    .split(/[、,，\s]+/u)
    .map((word) => word.trim().slice(0, 10))
    .filter(Boolean)
    .slice(0, 4);
  return EventSuggestion.parse({
    title: field("title"),
    subtitle: field("subtitle"),
    description: field("description"),
    audience: field("audience"),
    keywords,
    kind: EventSuggestion.shape.kind.catch("custom").parse(field("kind")),
  });
}

export function createModelDrafter(
  options: Omit<CreationOptions, "fetch"> & { request?: typeof fetch },
): EventDrafter {
  const draft = createCreationDrafter({ ...options, fetch: options.request });
  return async (idea) => suggestion(await draft({ id: "event", idea }));
}

export function createDrafterFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const key = env.EVENT_DRAFT_API_KEY ?? env.DEEPSEEK_API_KEY;
  if (!key?.trim()) return undefined;
  return createModelDrafter({
    key,
    baseUrl: env.EVENT_DRAFT_BASE_URL ?? "https://api.deepseek.com/v1",
    model: env.EVENT_DRAFT_MODEL ?? "deepseek-flash",
  });
}
