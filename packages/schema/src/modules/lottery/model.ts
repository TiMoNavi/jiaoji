import { z } from "zod";
import { Uuid } from "../../common";
import { opening } from "../../opening-window";
export const LotteryPrize = z.object({
  id: Uuid,
  name: z.string().trim().min(1).max(40),
  count: z.int().min(1).max(100),
});
export type LotteryPrize = z.infer<typeof LotteryPrize>;

export const LotteryConfig = z.object({
  opens_at: opening,
  prizes: z.array(LotteryPrize).max(10),
  /** 接了打卡任务时，至少完成几项才有资格 */
  min_tasks: z.int().min(1).max(30),
});
export type LotteryConfig = z.infer<typeof LotteryConfig>;

export interface LotteryData {
  winners: { prize_id: string; user_id: string; name: string }[];
  /** 本人现在是否在抽奖范围里 */
  eligible: boolean;
  /** 本人还未达标的条件或不能再参加的原因，符合条件时为空 */
  eligibility_reasons: string[];
  /** 尚有名额且无人可抽时的说明 */
  empty_reason?: string;
  /** 只有管理者能看到还能抽中的人数 */
  remaining?: number;
}
