/** 单进程部署时的数据来源：各模块的接口直接在本进程里实现，读同一个库。 */
import type { Db } from "@jiaoji/db";
import { createActivityApi } from "./activity";
import { createEventApi } from "./events";
import { createIdentityApi } from "./identity";
import { createProfileApi } from "./profile";
import { createMatchData } from "@jiaoji/match/member-data";
import type { MatchData } from "@jiaoji/match/service";

export function createDbMatchData(
  db: Db,
  /** 画像单独部署时传远程客户端 */
  profiles: Parameters<typeof createMatchData>[0]["profiles"] = createProfileApi(db),
  /** 账号单独部署时传远程客户端 */
  identity: Parameters<typeof createMatchData>[0]["identity"] = createIdentityApi(db),
  /** 活动单独部署时传远程客户端 */
  events: Parameters<typeof createMatchData>[0]["events"] = createEventApi(db),
  /** 活动板块单独部署时传远程客户端 */
  activities: Parameters<typeof createMatchData>[0]["activities"] = createActivityApi(db),
): MatchData {
  return createMatchData({
    identity,
    events,
    activities,
    profiles,
  });
}
