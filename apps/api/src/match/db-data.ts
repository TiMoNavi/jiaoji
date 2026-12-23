/** 单进程部署时的数据来源：各模块的接口直接在本进程里实现，读同一个库。 */
import type { Db } from "@jiaoji/db";
import { createIdentityApi } from "../account/public";
import { createEventApi } from "../events/public";
import { createProfileApi } from "../profile/public";
import { createMatchData } from "./member-data";
import type { MatchData } from "./service";

export function createDbMatchData(
  db: Db,
  /** 画像单独部署时传远程客户端 */
  profiles: Parameters<typeof createMatchData>[0]["profiles"] = createProfileApi(db),
  /** 账号单独部署时传远程客户端 */
  identity: Parameters<typeof createMatchData>[0]["identity"] = createIdentityApi(db),
  /** 活动单独部署时传远程客户端 */
  events: Parameters<typeof createMatchData>[0]["events"] = createEventApi(db),
): MatchData {
  return createMatchData({
    identity,
    events,
    profiles,
  });
}
