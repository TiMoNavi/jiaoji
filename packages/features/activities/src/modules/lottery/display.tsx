import type { LotteryData } from "@jiaoji/schema";
import type { Lottery } from "../../activity-types";
import { Scene } from "../../outcomes/scene";
import { Reveal } from "./reveal";
import "./winners.css";

type Winner = LotteryData["winners"][number];
type WinnersProps = {
  activity: Lottery;
  code?: string;
  organizer?: boolean;
  onVoid?: (winner: Winner) => void;
  disabled?: boolean;
};

export function prizesFor({ config, data }: Lottery) {
  const groups = config.prizes.map((prize) => ({
    ...prize,
    winners: data.winners.filter((winner) => winner.prize_id === prize.id),
  }));
  const records = groups.flatMap((group) => group.winners);
  const people = new Set(records.map((record) => record.user_id)).size;
  return { groups, records: records.length, people };
}

function Prize({
  prize,
  controls,
}: {
  prize: ReturnType<typeof prizesFor>["groups"][number];
  controls: WinnersProps;
}) {
  const { onVoid, disabled } = controls;
  return (
    <li>
      <h4>
        {prize.name} <small>{prize.count} 份</small>
      </h4>
      {!prize.winners.length ? (
        <p className="jr-help">暂无中奖记录</p>
      ) : (
        <ul>
          {prize.winners.map((winner) => (
            <li key={winner.user_id}>
              <span>{winner.name}</span>
              {onVoid && (
                <button
                  type="button"
                  disabled={disabled}
                  className="ap-link ec-danger"
                  aria-label={"作废“" + winner.name + "”的“" + prize.name + "”中奖记录"}
                  onClick={() => onVoid(winner)}
                >
                  作废
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// 公开视图只含仍有效的成员。管理者还会收到已离场但占用名额的记录，不能通过显示名推断身份。
export function Winners(props: WinnersProps) {
  const { activity, code, organizer, onVoid } = props;
  const { groups, records, people } = prizesFor(activity);
  if (!records) return null;
  const summary = organizer || onVoid ? records + " 条中奖记录" : people + " 人中奖";
  return (
    <Scene
      art={<Reveal />}
      palette="peach"
      title="幸运开奖"
      note={
        <>
          {groups.length} 个奖项 · <span>{summary}</span>
        </>
      }
      code={code}
    >
      <h3 className="jr-heading">中奖名单</h3>
      <ul className="jr-prizes" data-controls={!!onVoid}>
        {groups.map((prize) => (
          <Prize key={prize.id} prize={prize} controls={props} />
        ))}
      </ul>
    </Scene>
  );
}
