/** 单进程部署时的联系方式模块装配。 */
import { createContactModule as createModule, createContactSubmission } from "@jiaoji/contact";
import type { Db } from "@jiaoji/db";
import type { InternalApi, MATCH_INTERNAL } from "@jiaoji/schema";
import type { ApiModule } from "@jiaoji/server";
import { introductionRoutes } from "../../../src/introduction";
import { createEventApi, localSignups } from "./events";
import { createIdentityApi } from "./identity";

type Dependencies = Parameters<typeof createModule>[4];
type Match = Pick<InternalApi<typeof MATCH_INTERNAL>, "recommendationSource">;

// 轻量联调没有推荐交付记录，不能给推荐作证；联系方式模块仍可核对旧回执。
const unconfigured: Match = {
  recommendationSource: async () => ({ available: false, proof: null }),
};

export function createContactModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  contactKey: string,
  { match = unconfigured, ...options }: Partial<Dependencies> & { match?: Match } = {},
): ApiModule {
  const sources = {
    identity: createIdentityApi(db),
    signups: localSignups(db),
    events: createEventApi(db),
    ...options,
  };
  const requests = introductionRoutes(authenticate, origin, {
    match,
    contacts: createContactSubmission(db, sources),
  });
  const register = createModule(db, authenticate, origin, contactKey, sources);
  return (api) => {
    requests(api);
    register(api);
  };
}
