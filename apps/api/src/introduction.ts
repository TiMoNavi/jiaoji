import {
  IntroductionRequest,
  type CONTACT_SUBMISSION,
  type InternalApi,
  type MATCH_INTERNAL,
} from "@jiaoji/schema";
import { AppError, httpGuards, type ApiModule, type Authenticate } from "@jiaoji/server";
import { ZodError } from "zod";

type Sources = {
  contacts: InternalApi<typeof CONTACT_SUBMISSION>;
  match: Pick<InternalApi<typeof MATCH_INTERNAL>, "recommendationSource">;
};

// 只传推荐的四个编号。首次送达后原推荐可能过期，是否可以取回旧回执仍由联系方式模块判断。
async function sourceProof(match: Sources["match"], user_id: string, input: IntroductionRequest) {
  const { event_id, target_id, recommendation_id } = input;
  if (!event_id || !recommendation_id) return null;
  const reference = { user_id, event_id, target_id, recommendation_id };
  try {
    const { available, proof } = await match.recommendationSource(reference);
    if (!available || !proof) return null;
    if (
      proof.user_id !== user_id ||
      proof.event_id !== event_id ||
      proof.target_id !== target_id ||
      proof.recommendation_id !== recommendation_id
    )
      return null;
    return proof;
  } catch (error) {
    if (error instanceof ZodError) return null;
    if (
      error instanceof AppError &&
      ["forbidden", "not_found", "gone", "conflict"].includes(error.code)
    )
      return null;
    throw error;
  }
}

export function introductionRoutes(
  authenticate: Authenticate,
  origin: string,
  { match, contacts }: Sources,
): ApiModule {
  const { writer } = httpGuards(authenticate, origin);
  return (api) => {
    api.post("/contacts/requests", async (c) => {
      const user_id = (await writer(c)).toLowerCase();
      const input = IntroductionRequest.safeParse(await c.req.json().catch(() => null));
      if (!input.success)
        throw new AppError("validation_failed", "请检查介绍内容", input.error.issues);
      const proof = await sourceProof(match, user_id, input.data);
      const result = await contacts.submitIntroduction({ user_id, input: input.data, proof });
      c.header("Cache-Control", "no-store");
      return c.json(result, result.already_sent ? 200 : 201);
    });
  };
}
