import type { LotteryData } from "@jiaoji/schema";
import type { Lottery } from "../activity-types";

export const Failure = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="ev-error">
      {text}
    </p>
  ) : null;

type WinnersProps = {
  activity: Lottery;
  onVoid?: (winner: LotteryData["winners"][number]) => void;
  disabled?: boolean;
};

export function Winners({ activity, onVoid, disabled }: WinnersProps) {
  const { config, data } = activity;
  return config.prizes.map((prize) => {
    const drawn = data.winners.filter((winner) => winner.prize_id === prize.id);
    return (
      <div key={prize.id} className="act-team">
        <strong>
          {prize.name} × {prize.count}
        </strong>
        {drawn.length === 0 ? (
          <span>暂无中奖记录</span>
        ) : (
          <ul className="act-rows">
            {drawn.map((winner) => (
              <li key={winner.user_id}>
                <span>{winner.name}</span>
                {onVoid && (
                  <button
                    type="button"
                    className="ap-link ec-danger"
                    disabled={disabled}
                    onClick={() => onVoid(winner)}
                  >
                    作废
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  });
}
