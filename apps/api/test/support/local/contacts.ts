/** 单进程部署时的联系方式模块装配。 */
import { createContactModule as createModule } from "@jiaoji/contact";
import type { Db } from "@jiaoji/db";
import { createEventApi } from "./events";
import { createIdentityApi } from "./identity";

type Dependencies = Parameters<typeof createModule>[4];

export function createContactModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  contactKey: string,
  { identity = createIdentityApi(db), events = createEventApi(db) }: Partial<Dependencies> = {},
) {
  return createModule(db, authenticate, origin, contactKey, { identity, events });
}
