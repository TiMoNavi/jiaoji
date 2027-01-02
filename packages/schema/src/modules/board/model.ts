import { z } from "zod";
import { IsoDateTime } from "../../common";
import { opening, orderedWindow } from "../../opening-window";
import type { Person, PosterPerson } from "../../activity";
export const BoardConfig = z
  .object({
    opens_at: opening,
    /** 接了组队板块时，允许没有队伍的人以个人身份提交。 */
    allow_solo: z.boolean().optional(),
    /** 提交截止时间；空表示不设 */
    closes_at: IsoDateTime.nullable(),
  })
  .refine(orderedWindow, { message: "项目提交截止时间要晚于开放时间", path: ["closes_at"] });
export type BoardConfig = z.infer<typeof BoardConfig>;

export interface EntryView {
  tagline?: string;
  progress?: string;
  contributions?: { user_id: string; description: string }[];
  poster_members?: PosterPerson[];
  id: string;
  title: string;
  summary: string;
  /** 作者写的项目缺口。旧作品按空数组展示。 */
  gaps: string[];
  url: string;
  /** 队伍项目是队名，个人项目是本人昵称 */
  by: string;
  team_id: string | null;
  members: Person[];
  updated_at: string;
  mine: boolean;
}

export interface BoardData {
  /** 仅管理者可见。确有历史交件时，即使作品已隐藏也不能切换提交方式。 */
  submissions_locked?: boolean;
  entries: EntryView[];
  /** 接了组队板块时按队伍提交 */
  by_team: boolean;
  allow_solo?: boolean;
}
