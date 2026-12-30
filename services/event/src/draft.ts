/** 老接口继续只给文案，模板是否采用、何时保存和发布仍由主办方决定。 */
import { defaultEventKind, EventSuggestion, type CreationDraft } from "@jiaoji/schema";
import {
  AppError,
  createCreationDrafter,
  draftReference,
  maskDraftContacts,
  type CreationOptions,
} from "@jiaoji/server";

export type EventDrafter = (idea: string) => Promise<EventSuggestion>;

/** 模型擅自增加事实时，只能退回本人明确说要举办的活动，不拼接或重写其他材料。 */
function ownIntroduction(idea: string) {
  const source = idea.trim();
  const clause = source.split(/[，,。；;！!\r\n]/u)[0]!.trim();
  // 只能省掉末尾单列的联系方式，不截断否定、条件、时间或归属。
  const tail = maskDraftContacts(source.slice(clause.length)).replace(/[\s，,。；;！!：:]/gu, "");
  if (
    (tail && !/^(?:联系我|电话|手机|邮箱|微信|咨询)?\[(?:手机号|邮箱|微信号)\]$/u.test(tail)) ||
    !/^(?:想|打算|计划|准备)?(?:办一场|办个|举办|组织|开展)[\p{Script=Han}a-zA-Z]{2,28}$/u.test(
      clause,
    ) ||
    !draftReference(clause) ||
    /(?:个人|隐私|私密|仅供|不要|不公开|面向|适合|受众|姓名|地址|口令|密码|证件|联系方式|分工|负责)/u.test(
      clause,
    )
  )
    throw new AppError("upstream_failed", "AI 没能核对活动简介，可以重试或直接自己填");
  return clause;
}

function suggestion(draft: CreationDraft, idea: string) {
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
    description: field("description") || ownIntroduction(idea),
    audience: field("audience"),
    keywords,
    kind: EventSuggestion.shape.kind.catch(defaultEventKind).parse(field("kind")),
  });
}

export function createModelDrafter(
  options: Omit<CreationOptions, "fetch"> & { request?: typeof fetch },
): EventDrafter {
  const draft = createCreationDrafter({ ...options, fetch: options.request });
  return async (idea) =>
    suggestion(await draft({ id: "event", idea }, {}, { requireText: ["description"] }), idea);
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
