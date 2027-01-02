/** 单进程部署时的数据来源：各模块的接口直接在本进程里实现，读同一个库。 */
import type { Db } from "@jiaoji/db";
import { createActivityApi } from "./activity";
import { localSignups } from "./events";
import { createIdentityApi } from "./identity";
import { createProfileApi } from "./profile";
import { createMatchData, type MatchSources } from "@jiaoji/match/member-data";
import type { MatchData } from "@jiaoji/match/service";

export function createDbMatchData(
  db: Db,
  /** 画像单独部署时传远程客户端 */
  profiles: MatchSources["profiles"] = createProfileApi(db),
  /** 账号单独部署时传远程客户端 */
  identity: MatchSources["identity"] = createIdentityApi(db),
  /** 报名单独部署时传远程客户端 */
  signups: MatchSources["signups"] = localSignups(db),
  /** 活动板块单独部署时传远程客户端 */
  activities: MatchSources["activities"] = createActivityApi(db),
): MatchData {
  return createMatchData({
    identity,
    signups,
    activities,
    profiles: { matchEvidence: profiles.matchEvidence, matchPage: profiles.matchPage },
  });
}
