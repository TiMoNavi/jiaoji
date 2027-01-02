/** 单进程部署时的活动板块装配。独立部署的 activity 服务只能传远程客户端。 */
import { createActivityModule as createModule } from "@jiaoji/activity";
import { createActivityApi as createApi } from "@jiaoji/activity/public";
import type { Db } from "@jiaoji/db";
import { createEventApi, localSignups } from "./events";
import { createProfileApi } from "./profile";
import { localCards } from "./identity";

type ModuleOptions = Parameters<typeof createModule>[3];

/** files 不给就没有附件 */
export function createActivityModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[1],
  origin: string,
  options: Partial<ModuleOptions> = {},
) {
  return createModule(db, authenticate, origin, {
    ...options,
    events: options.events ?? createEventApi(db),
    signups: options.signups ?? localSignups(db, options.clock),
    cards: options.cards ?? localCards(db),
  });
}

export function createActivityApi(
  db: Db,
  signups: Parameters<typeof createApi>[1] = localSignups(db),
) {
  const { report } = createActivityModule(db, async () => null, "http://localhost");
  return createApi(db, signups, report, createEventApi(db), {
    publishedUserIds: (input) => createProfileApi(db).publishedUserIds(input),
  });
}
