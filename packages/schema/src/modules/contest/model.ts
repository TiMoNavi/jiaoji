import { z } from "zod";
import { Uuid, IsoDateTime } from "../../common";
import { opening, orderedWindow } from "../../opening-window";
import { ContestSource, ContestScoring } from "../../extension-contracts";
export const ContestCriterion = z.object({
  id: Uuid,
  name: z.string().trim().min(1).max(20),
  max: z.int().min(1).max(100),
});
export type ContestCriterion = z.infer<typeof ContestCriterion>;

export const ManualEntrant = z.strictObject({
  id: Uuid,
  title: z.string().trim().min(1).max(60),
  by: z.string().trim().max(60).optional(),
  track: z.string().trim().max(20).optional(),
});
export type ManualEntrant = z.infer<typeof ManualEntrant>;

export const ContestConfig = z
  .object({
    source: ContestSource.optional(),
    scoring: ContestScoring.optional(),
    entrants: z
      .array(ManualEntrant)
      .max(500)
      .refine((items) => items.length === new Set(items.map((item) => item.id)).size)
      .optional(),
    /** 赛道名；空表示不分赛道 */
    tracks: z.array(z.string().trim().min(1).max(20)).max(8),
    criteria: z.array(ContestCriterion).min(1).max(8),
    /** 评委的账号 */
    judges: z.array(Uuid).max(30),
    /** 每个成员能投几票；0 表示不开观众投票 */
    audience_votes: z.int().min(0).max(10),
    /** 评分和投票按自己的开放时间执行，活动切换时段不会提前开放。 */
    opens_at: opening,
    /** 打分和投票截止时间；空表示不设 */
    closes_at: IsoDateTime.nullable(),
  })
  .refine((c) => !c.entrants?.length || c.source === "manual", {
    message: "只有手动录入的比赛可以保存参赛名单",
    path: ["entrants"],
  })
  .refine(orderedWindow, {
    message: "比赛截止时间要晚于开放时间",
    path: ["closes_at"],
  });
export type ContestConfig = z.infer<typeof ContestConfig>;

export interface ContestEntry {
  id: string;
  title: string;
  by: string;
  track: string;
  /** 本人参与的项目：不能给自己打分和投票 */
  mine: boolean;
}

export interface ContestResult {
  entry_id: string;
  title: string;
  by: string;
  track: string;
  /** 同一赛道内的名次；并列同名次。没有评委打分的不排名 */
  rank: number | null;
  /** 主办方直接录入的比分，如 62 比 57 */
  scoreline?: string;
  /** 各评委总分的平均 */
  score: number | null;
  judged_by: number;
  votes: number;
}

export interface ContestData {
  manual?: { entry_id: string; score?: number; rank?: number; scoreline?: string }[];
  entries: ContestEntry[];
  /** 助手拿不到参赛清单，获准时只提供已核实数量。 */
  entry_count?: number;
  is_judge: boolean;
  /** 本人打过的分：项目 → 评分项 → 分数 */
  my_scores: Record<string, Record<string, number>>;
  my_votes: string[];
  /** 公布时间；没公布是 null */
  published_at: string | null;
  /** 公布后所有人可见；公布前只有主办方能看到实时汇总 */
  results: ContestResult[] | null;
}

export function contestSource(config: ContestConfig): ContestSource {
  return config.source ?? "entries";
}

export function contestScoring(config: ContestConfig): ContestScoring {
  return config.scoring ?? "combined";
}
