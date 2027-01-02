import { z } from "zod";
import { IsoDateTime } from "../../common";
import type { Person, PosterPerson } from "../../activity";
export const TEAM_SIZE_LIMIT = 50;

export const TeamConfig = z.object({
  /** 一支队伍最多几个人 */
  max_size: z.int().min(2).max(TEAM_SIZE_LIMIT),
  /** 组队截止时间；空表示不设 */
  closes_at: IsoDateTime.nullable(),
});
export type TeamConfig = z.infer<typeof TeamConfig>;

export interface TeamApplication {
  id: string;
  status: "pending" | "accepted" | "rejected";
}

export interface TeamView {
  idea?: string;
  progress?: string;
  poster_members?: PosterPerson[];
  /** 被撤下的招募仅向队员留退出入口。不得展示或编辑原文，也不能再申请、审批。 */
  hidden?: boolean;
  id: string;
  name: string;
  recruiting: string;
  /** 仍在招募的方向，队长可在停招后继续查看已保存的内容。 */
  gaps: string[];
  remaining: number;
  recruitment_open: boolean;
  leader_id: string;
  members: Person[];
  /** 只有队长和主办方能看到 */
  applicants?: (Person & { note: string; application_id?: string })[];
  /** 仅本人可见，用于打开自己的申请结果。 */
  my_application?: TeamApplication;
}

export interface TeamData {
  teams: TeamView[];
  /** 本人所在的队伍 */
  my_team_id: string | null;
  /** 本人申请中的队伍 */
  applied: string[];
}
