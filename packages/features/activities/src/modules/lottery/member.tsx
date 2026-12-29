"use client";
import type { Lottery, BlockProps } from "../../activity-types";
import { Heading, Management } from "../../activity-controls";
import { activityHref } from "../../activity-state";
import { connectedTo } from "../../resource-links";
import { blockDefinition } from "@jiaoji/schema";
function lotteryHint(props: BlockProps<Lottery>) {
  const { activity, participant, ended } = props;
  if (!participant) return "主办方负责开奖，不参加抽奖。";
  if (ended) return "活动已结束，查看已公布的中奖名单。";
  if (activity.data.eligible) return "你已满足抽奖条件，等待主办方开奖。";
  return activity.data.eligibility_reasons.join(" · ") || "还未达到抽奖条件。";
}

function Conditions(props: BlockProps<Lottery>) {
  const { activity, code, items } = props;
  const checks = connectedTo(items, activity, "attendees");
  const tasks = connectedTo(items, activity, "completions");
  if (!checks && !tasks) return null;
  return (
    <div className="ac-stack">
      <h3>参加条件</h3>
      <div className="ac-actions">
        {checks && (
          <a className="ac-secondary" href={activityHref(code, checks)}>
            {"checked_in_at" in checks.data && checks.data.checked_in_at && !checks.data.historical
              ? "已签到 · 查看记录"
              : (blockDefinition(checks.kind).home.sourceCaption ?? checks.title)}
          </a>
        )}
        {tasks && (
          <a className="ac-secondary" href={activityHref(code, tasks)}>
            至少完成 {activity.config.min_tasks} 项打卡
          </a>
        )}
      </div>
    </div>
  );
}
export function LotteryBlock(props: BlockProps<Lottery>) {
  const { activity, eventId, organizer, participant, ended } = props;
  const { config, data } = activity;
  return (
    <>
      <Heading
        {...props}
        summary={lotteryHint(props)}
        status={participant && data.eligible && !ended ? "具备资格" : undefined}
      />
      {organizer && (
        <Management eventId={eventId} activityId={activity.id}>
          管理开奖
        </Management>
      )}
      {participant && !ended && <Conditions {...props} />}
      {!config.prizes.length && <p className="ac-empty">暂时还没有奖项。</p>}
      {data.empty_reason && organizer && <p className="ac-warning">{data.empty_reason}</p>}
      <Prizes activity={activity} />
    </>
  );
}

function Prizes({ activity }: { activity: Lottery }) {
  const { config, data } = activity;
  return (
    <div className="ac-cards">
      {config.prizes.map((prize) => {
        const winners = data.winners.filter((winner) => winner.prize_id === prize.id);
        return (
          <article key={prize.id} className="ac-card">
            <div className="ac-title">
              <h3>{prize.name}</h3>
              <span className="ac-badge">{prize.count} 份</span>
            </div>
            {winners.length ? (
              <>
                <h4>中奖名单</h4>
                <ul className="ac-gaps">
                  {winners.map((winner) => (
                    <li key={winner.user_id}>{winner.name}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="ac-muted">暂无中奖记录</p>
            )}
          </article>
        );
      })}
    </div>
  );
}
