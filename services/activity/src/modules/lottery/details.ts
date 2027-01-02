import { randomUUID } from "node:crypto";
import {
  LotteryConfig,
  TasksConfig,
  type ActivityHomeModule,
  type ActivityView,
} from "@jiaoji/schema";
import type { CardSnapshot } from "../../cards/snapshot";
import { base, availability } from "../../cards/progress";
import { previous, copyLabel } from "../../copy/labels";
import type { InspectSettings, SetupIssue } from "../../integration";
export function progressOf(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  if (view.kind !== "lottery") throw new Error("抽奖视图类型错误");
  const won = view.data.winners.some((item) => item.user_id === snapshot.actor.userId);
  const results = view.data.winners.length > 0;
  const { status, allowed, opens_at } = availability(view, snapshot, {
    completed: won,
    readonly: results && !view.data.eligible,
    blocked: !view.data.eligible,
  });
  const reasons = snapshot.ended ? ["活动已结束"] : view.data.eligibility_reasons;
  return {
    ...base(view, status, results ? ["view", "results"] : ["view"]),
    kind: view.kind,
    opens_at,
    won,
    eligible: allowed,
    reasons,
  };
}

export function copyLottery(value: unknown): LotteryConfig {
  const config = previous(LotteryConfig, value);
  return {
    prizes: config.prizes.map(({ name, count }, index) => ({
      id: randomUUID(),
      name: copyLabel(name, "奖项 " + (index + 1)),
      count,
    })),
    min_tasks: config.min_tasks,
  };
}

export function lotteryIssues({ row, rows }: InspectSettings): SetupIssue[] {
  const { prizes, min_tasks } = LotteryConfig.parse(row.config);
  const messages: SetupIssue[] = [];
  if (!prizes.length) messages.push({ field: "prizes", action: "请添加至少一个奖项" });
  const source = rows.find((s) => s.id === row.links.completions);
  const count = source && TasksConfig.safeParse(source.config).data?.tasks.length;
  if (count && min_tasks > count)
    messages.push({
      field: "min_tasks",
      action: "请将抽奖门槛降到 " + count + " 项以内或增加任务",
    });
  return messages;
}
