import { AppError } from "@jiaoji/server";
import { stale, type DiscoverySources, type Frame } from "./access";

/** 发布与推荐授权是两件事。只核对本次允许查询的作者，组队只核对本人。 */
export async function publishedForCards(
  sources: DiscoverySources,
  frame: Frame,
  scope: "cards" | "team",
) {
  const user_id = frame.actor;
  const self = { user_id, admission_id: frame.admissionId };
  const { targets } =
    scope === "team"
      ? { targets: [self] }
      : await sources.activities.publicationTargets({ event_id: frame.event.id, user_id });
  const eligible = targets.filter(
    (target) =>
      frame.admissions.get(target.user_id) === target.admission_id &&
      (target.user_id === user_id ||
        (!frame.ended && ["members", "public"].includes(frame.peopleVisibility))),
  );
  if (!eligible.some((target) => target.user_id === user_id)) throw stale();
  const ids = eligible.map((target) => target.user_id);
  const answer = await sources.profiles.publishedUserIds({ ids }).catch(() => {
    throw new AppError("unavailable", "暂时无法确认画像是否发布，请稍后重试");
  });
  const approved = new Set(answer.ids);
  if (!approved.has(user_id)) throw new AppError("forbidden", "请先发布我的画像，完成后再回来找人");
  return eligible.filter((target) => approved.has(target.user_id));
}
