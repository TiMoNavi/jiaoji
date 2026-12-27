import { ApiFailure } from "@jiaoji/api-client";
import { EventPost, PostPage, type CreatePost } from "@jiaoji/schema";
import { plazaRequest, postsPath, uncertain } from "./plaza-api";

export type Submission = { eventId: string; original?: string; payload: CreatePost };

function matches(row: EventPost, payload: CreatePost) {
  return (
    row.kind === payload.kind &&
    row.body === payload.body &&
    row.images.map((image) => image.id).join() === payload.image_ids.join()
  );
}

export async function checkPost({ eventId, original, payload }: Submission) {
  if (original) {
    const path = postsPath(eventId, "all") + "/" + original;
    const result = EventPost.safeParse(await plazaRequest(path));
    if (!result.success || result.data.id !== original)
      throw new ApiFailure("internal", "暂时无法核对这条帖子。");
    return matches(result.data, payload) ? result.data : null;
  }
  const mine = PostPage.safeParse(await plazaRequest(postsPath(eventId, "mine")));
  if (!mine.success) throw new ApiFailure("internal", "暂时无法核对我的帖子。");
  const saved = mine.data.items.find((row) => matches(row, payload));
  // 图片只会绑定一个帖子。纯文字可能与之前发过的一样，不能只凭正文认定本次成功。
  if (saved && !payload.image_ids.length)
    throw new Error("我的帖子中已有相同文字，请返回广场查看后再决定是否重发。");
  return saved ?? null;
}

export async function savePost({ eventId, original, payload }: Submission) {
  const { body, image_ids } = payload;
  const base = postsPath(eventId, "all");
  const response = original
    ? await plazaRequest(base + "/" + original, "PATCH", { body, image_ids })
    : await plazaRequest(base, "POST", payload);
  const saved = EventPost.safeParse(response);
  if (!saved.success || (original && saved.data.id !== original))
    throw new ApiFailure("internal", "提交结果不完整。");
  return saved.data;
}

export async function changePost<T>(
  path: string,
  write: () => Promise<T>,
  reconcile: (current: EventPost) => T,
) {
  try {
    return await write();
  } catch (failure) {
    if (!uncertain(failure)) throw failure;
    const latest = await plazaRequest<EventPost>(path);
    if (!latest || path.split("/").at(-1) !== latest.id) throw failure;
    return reconcile(latest);
  }
}
