import { isDeepStrictEqual } from "node:util";
import { matchPersonCard, type ProfileData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { publishedForEvent, visiblePage } from "../member-data";
import type { Frame } from "./access";
import type { DiscoveryOptions } from "./options";

export function visiblePublication(frame: Frame, id: string, page: ProfileData | null) {
  const publication = frame.people.get(id)?.pub_no;
  if (!publication || !page || !publishedForEvent(page, frame.event.id, publication)) return;
  return visiblePage(page, { event_id: frame.event.id, viewer_id: frame.actor }, true);
}

async function personPage(options: DiscoveryOptions, frame: Frame, id: string) {
  const pub_no = frame.people.get(id)?.pub_no;
  if (!pub_no) return;
  const { page } = await options.sources.profiles.matchPage({
    event_id: frame.event.id,
    viewer_id: frame.actor,
    user_id: id,
    pub_no,
  });
  return visiblePublication(frame, id, page);
}

// 只取本轮选中的人，不预取候选池中的整份资料，也不把展示数据放入推荐日志。
export async function pagesFor(options: DiscoveryOptions, frame: Frame, ids: string[]) {
  try {
    const pages = await Promise.all(
      ids.map(async (id) => [id, await personPage(options, frame, id)] as const),
    );
    return new Map(pages);
  } catch {
    throw new AppError("unavailable", "暂时无法核对本场画像，请稍后重试");
  }
}

export function personView(
  before: Frame,
  current: Frame,
  id: string,
  page: ProfileData | undefined,
  needs: readonly string[] = [],
) {
  if (
    !page ||
    before.admissions.get(id) !== current.admissions.get(id) ||
    !isDeepStrictEqual(before.people.get(id), current.people.get(id))
  )
    return;
  return { id, display_name: page.owner.displayName, card: matchPersonCard(page, needs) };
}
