import type { LotteryData } from "@jiaoji/schema";
import type { Lottery } from "../activity-types";

export const Failure = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="ev-error">
      {text}
    </p>
  ) : null;

export function Winners({
  activity,
  onVoid,
}: {
  activity: Lottery;
  onVoid?: (winner: LotteryData["winners"][number]) => void;
}) {
  const { config, data } = activity;
  return config.prizes.map((prize) => {
    const drawn = data.winners.filter((winner) => winner.prize_id === prize.id);
    return (
      <p key={prize.id}>
        <b>
          {prize.name} × {prize.count}
        </b>
        ：{drawn.length === 0 && "还没开"}
        {drawn.map((winner) => (
          <span key={winner.user_id}>
            {winner.name}{" "}
            {onVoid && (
              <button type="button" className="ap-link" onClick={() => onVoid(winner)}>
                作废
              </button>
            )}{" "}
          </span>
        ))}
      </p>
    );
  });
}
