import type { ActivityHome, ActivityTeamCard, ActivityTeamRequest } from "@jiaoji/schema";
import type { ActivityIntegration } from "../integration";
import type { CardSnapshot } from "./snapshot";
import type { Row } from "../service/types";
import { entrances } from "../generated/extensions/entrances";

/** 裁剪与进度用同一次入场核验，未声明作者来源的板块不参与候选人的查询。 */
type CardEntry = Pick<ActivityIntegration, "progress"> & {
  forAdmission?: (row: Row, userId: string, admission: string | undefined) => Row;
  authors?: (state: unknown, admissions: ReadonlyMap<string, string>) => string[];
  agenda?: (snapshot: CardSnapshot) => ActivityHome["schedule"];
  currentTeam?: (snapshot: CardSnapshot, request: ActivityTeamRequest) => ActivityTeamCard;
};
export const cards: Partial<Record<string, CardEntry>> = entrances;
