import type { Lottery } from "../../activity-types";
import type { EventClock } from "../../manage/clock";
import { statusOf } from "../../manage/model";

type Prize = Lottery["config"]["prizes"][number];

export function prizeSlots(activity: Lottery, prize: Prize) {
  return (
    prize.count - activity.data.winners.filter((winner) => winner.prize_id === prize.id).length
  );
}

export function drawReason(activity: Lottery, prize: Prize, clock: EventClock, changed: boolean) {
  if (changed) return "请先保存奖项";
  if (prizeSlots(activity, prize) <= 0) return "已抽完";
  const status = statusOf(activity, clock);
  if (status !== "已开放") return status;
  if (!activity.data.remaining) return activity.data.empty_reason || "暂无符合条件的成员";
  return "";
}
