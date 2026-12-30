import { activityGames, activityPerson } from "@jiaoji/schema";
import type { AssistantReader } from "../../assistant-data";
import type { AssistantProjection } from "../../integration";

/** 只给当前读者已能看到的获奖名单，不返回内部编号和入场凭证。 */
export const projectPrizes: AssistantProjection = (
  view,
  tool,
  _now,
  personId,
): ReturnType<AssistantProjection> => {
  if (view.kind !== "lottery") return;
  const { title, config, data } = view;
  if (tool === activityGames.name) {
    const prizes = config.prizes.map((prize) => ({
      name: prize.name,
      count: prize.count,
      winners: data.winners.filter((w) => w.prize_id === prize.id).map((w) => w.name),
    }));
    return { lotteries: [{ name: title, eligible: data.eligible, prizes }] };
  }
  if (tool === activityPerson.name && personId) {
    const prizes = data.winners
      .filter((w) => w.user_id === personId)
      .flatMap((w) => config.prizes.find((p) => p.id === w.prize_id)?.name ?? []);
    return { prizes };
  }
};

export default {
  read({ tool, fields }) {
    const items = fields();
    return tool === activityPerson.name
      ? { prizes: items.get("prizes") ?? [] }
      : { lotteries: items.get("lotteries") ?? [] };
  },
} satisfies AssistantReader;
