import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiClient from "@jiaoji/api-client";
import { api, ApiFailure } from "@jiaoji/api-client";
import { originalWidgetId, type EventPost } from "@jiaoji/schema";
import {
  instancePath,
  imageUrl,
  postAction,
  mergePosts,
  plazaRequest,
  postsPath,
  removed,
  prepareImage,
} from "../src/plaza-api";
import { draftKey, parseDraft } from "../src/post-draft";
import { editorStatus } from "../src/post-editor-state";
import {
  checkPost,
  changePost,
  photoPost,
  savePost,
  togglePostLike,
  type Submission,
} from "../src/post-write";

vi.mock("@jiaoji/api-client", async (original) => ({
  ...(await original<typeof ApiClient>()),
  api: vi.fn(),
}));

const call = vi.mocked(api);
afterEach(() => call.mockReset());

const member = "b2045ab7-d580-4b76-936e-9746483aab15";
const other = "b2045ab7-d580-4b76-936e-9746483aab16";
const first = "82c4ef64-0c13-4a8f-a000-85036e0bd118";
const second = "82c4ef64-0c13-4a8f-a000-85036e0bd119";

function example(id: string, pinned = false): EventPost {
  return {
    id,
    pinned,
    kind: "post",
    author: { display_name: "方屿", role: "member", handle: null },
    images: [],
    body: "三楼窗边有空位。",
    created_at: "2026-12-27T04:20:00Z",
    edited_at: null,
    comment_count: 0,
    like_count: 0,
    liked: false,
    can_edit: false,
    can_delete: false,
    can_pin: false,
  };
}

describe("同场广场", () => {
  it("公告、我的和翻页都走本场的筛选", () => {
    const path = "/events/" + first + "/posts";
    expect(postsPath(first, "all")).toBe(path);
    expect(postsPath(first, "mine")).toBe(path + "?mine=1");
    expect(postsPath(first, "announcement", "p+1")).toBe(path + "?kind=announcement&cursor=p%2B1");
  });

  it("下一页重叠时按最新授权结果去重，置顶在前", () => {
    const updated = { ...example(first), body: "场地改到二楼" };
    expect(mergePosts([example(first)], [updated, example(second, true)])).toEqual([
      example(second, true),
      updated,
    ]);
  });

  it("没有身份、移出或帖子不可见时不再留旧内容", () => {
    expect(removed(new ApiFailure("unauthorized", ""))).toBe(true);
    expect(removed(new ApiFailure("forbidden", ""))).toBe(true);
    expect(removed(new ApiFailure("not_found", ""))).toBe(true);
    expect(removed(new ApiFailure("network", ""))).toBe(false);
  });
});

describe("草稿", () => {
  it("换场、换人、身份不明都取不到上次留下的正文", () => {
    const key = draftKey(first, member);
    expect(key).toBeTruthy();
    expect(key).not.toBe("jiaoji:event-draft:" + first);
    expect(key).not.toBe(draftKey(second, member));
    expect(key).not.toBe(draftKey(first, other));
    expect(draftKey(first, "")).toBeNull();
  });

  it("只有主办方能恢复公告，损坏或超长的草稿不展示", () => {
    const item = { body: "明天九点在北门集合", kind: "announcement" };
    expect(parseDraft(JSON.stringify(item), true)).toEqual(item);
    expect(parseDraft(JSON.stringify(item), false)).toBeNull();
    expect(parseDraft(JSON.stringify({ body: "字".repeat(2001), kind: "post" }), true)).toBeNull();
    expect(parseDraft("旧格式", true)).toBeNull();
  });
});

describe("回执不明", () => {
  const outage = new ApiFailure("network", "暂时不可用");
  const row = example(second);
  const path = postsPath(first, "all") + "/" + row.id;
  const submission: Submission = {
    eventId: first,
    payload: { body: row.body, kind: "post", image_ids: [] },
  };

  it("可重试的读取只再读一次，不自动重发写操作", async () => {
    call.mockRejectedValueOnce(outage).mockResolvedValueOnce(row);
    await expect(plazaRequest(path)).resolves.toEqual(row);
    expect(call).toHaveBeenCalledTimes(2);
    call.mockRejectedValueOnce(outage);
    await expect(savePost(submission)).rejects.toBe(outage);
    expect(call).toHaveBeenCalledTimes(3);
    expect(call.mock.calls.every((args) => args[3] instanceof AbortSignal)).toBe(true);
  });

  it("点赞丢回执只重读原帖，不能再点一次把赞抵消掉", async () => {
    const send = vi.fn().mockRejectedValue(outage);
    call.mockResolvedValueOnce({ ...row, liked: true });
    await expect(changePost(path, send, (post) => post.liked)).resolves.toBe(true);
    expect(send).toHaveBeenCalledOnce();
    expect(call.mock.calls[0]?.slice(0, 2)).toEqual([path, "GET"]);
  });

  it("纯文字相同的旧帖无法证明刚才的发布已成功", async () => {
    call.mockResolvedValueOnce({ items: [row], next_cursor: null });
    await expect(checkPost(submission)).rejects.toThrow("已有相同文字");
    expect(call.mock.calls[0]?.[0]).toBe(postsPath(first, "mine"));
  });
});

describe("相册原帖", () => {
  const image = { id: first, width: 760, height: 440 };
  const post = { ...example(second), images: [image] };

  it("相册仅展示当前照片所属的原帖，原图移除或帖子不对应时不能点赞", async () => {
    const photo = { ...image, post_id: post.id, created_at: post.created_at };
    const path = postsPath(other, "all") + "/" + post.id;
    const read = () => photoPost(path, photo, new AbortController().signal);
    call.mockResolvedValueOnce(post);
    await expect(read()).resolves.toEqual(post);
    call
      .mockResolvedValueOnce({ ...post, id: other })
      .mockResolvedValueOnce({ ...post, images: [] });
    await expect(read()).rejects.toMatchObject({ code: "not_found" });
    await expect(read()).rejects.toMatchObject({ code: "not_found" });
    expect(call.mock.calls.map((args) => args.slice(0, 2))).toEqual(Array(3).fill([path, "GET"]));
  });

  it("原帖点赞与广场共用一次写入，回执不完整时只重读，拒绝访问时不重发", async () => {
    const path = postsPath(other, "all") + "/" + post.id;
    const saved = { liked: true, like_count: 3 };
    call.mockResolvedValueOnce({}).mockResolvedValueOnce({ ...post, ...saved });
    await expect(togglePostLike(path)).resolves.toEqual(saved);
    call.mockRejectedValueOnce(new ApiFailure("forbidden", "权限已变更"));
    await expect(togglePostLike(path)).rejects.toMatchObject({ code: "forbidden" });
    expect(call.mock.calls.map((args) => args.slice(0, 2))).toEqual([
      [path + "/like", "POST"],
      [path, "GET"],
      [path + "/like", "POST"],
    ]);
  });
});

describe("图文发布核对", () => {
  const image = { id: first, width: 760, height: 440 };
  const post = { ...example(second), images: [image] };
  const payload = { body: post.body, kind: post.kind, image_ids: [image.id] };

  it("本人新帖凭已绑定的图片编号找回，其他图片不能混用", async () => {
    call.mockResolvedValue({ items: [post], next_cursor: null });
    await expect(checkPost({ eventId: first, payload })).resolves.toEqual(post);
    const otherImages = { ...payload, image_ids: [other] };
    await expect(checkPost({ eventId: first, payload: otherImages })).resolves.toBeNull();
  });

  it("修改只交完整正文和图号，不能借编辑改变帖子类型", async () => {
    call.mockResolvedValueOnce(post);
    await expect(savePost({ eventId: first, payload, original: post.id })).resolves.toEqual(post);
    expect(call.mock.calls[0]?.slice(1, 3)).toEqual([
      "PATCH",
      { body: post.body, image_ids: [image.id] },
    ]);
  });

  it("撤回访问时停止，不重试或保留旧答复", async () => {
    const denied = new ApiFailure("forbidden", "已退出本场");
    call.mockRejectedValueOnce(denied);
    await expect(checkPost({ eventId: first, payload })).rejects.toBe(denied);
    expect(call).toHaveBeenCalledOnce();
  });
});

describe("广场配图", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("上传中或失败必须明确移除或重试，不能丢图发文", () => {
    const state = { body: "看这张图", busy: false, files: [] };
    expect(editorStatus(undefined, state).canSend).toBe(true);
    for (const status of ["uploading", "error"] as const) {
      const files = [{ key: 1, preview: "", status }];
      expect(editorStatus(undefined, { ...state, files }).canSend).toBe(false);
    }
    expect(editorStatus(undefined, { ...state, busy: true }).canSend).toBe(false);
    expect(editorStatus(undefined, { ...state, body: " " }).canSend).toBe(false);
  });

  it("浏览器处理图片失败也释放解码后的位图", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 2, height: 2, close }));
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    await expect(
      prepareImage(new File(["sample"], "image.png", { type: "image/png" })),
    ).rejects.toThrow("图片");
    expect(close).toHaveBeenCalledOnce();
  });
});

it("同一人的草稿分广场保存，旧原件仍能拿到原草稿", () => {
  expect(draftKey(first, member, originalWidgetId("plaza"))).toBe(draftKey(first, member));
  expect(draftKey(first, member, second)).not.toBe(draftKey(first, member));
  expect(draftKey(first, member, second)).not.toBe(draftKey(first, member, other));
  expect(draftKey(first, member, "bad")).toBeNull();
});
it("发帖、照片原帖、点赞、翻页和超时复核不丢入口", async () => {
  const input = example(second),
    base = postsPath(first, "all"),
    query = "?instance_id=" + other;
  const request: Submission = {
    eventId: first,
    instanceId: other,
    payload: { body: input.body, kind: input.kind, image_ids: [] },
  };
  call.mockResolvedValueOnce(input);
  await savePost(request);
  expect(call.mock.calls[0]?.[0]).toBe(base + query);
  expect(instancePath(postsPath(first, "mine", "c"), other)).toBe(
    base + "?mine=1&cursor=c&instance_id=" + other,
  );
  const path = instancePath(base + "/" + second, other, true);
  expect(imageUrl(first, second, other, true)).toBe(
    "/api/events/" + first + "/images/" + second + query + "&via_album=1",
  );
  call.mockRejectedValueOnce(new ApiFailure("network", "超时")).mockResolvedValueOnce(input);
  expect(await togglePostLike(path)).toEqual({ liked: false, like_count: 0 });
  expect(call.mock.calls.slice(1).map((args) => args[0])).toEqual([
    base + "/" + second + "/like" + query + "&via_album=1",
    path,
  ]);
  expect(postAction(instancePath(base + "/" + second + "/comments", other), member)).toBe(
    base + "/" + second + "/comments/" + member + query,
  );
});
