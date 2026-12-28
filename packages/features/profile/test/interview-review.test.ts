import { afterEach, expect, it, vi } from "vitest";
import type { ProfileData, ProfileFact } from "@jiaoji/schema";
import { originLabel } from "../src/cards/evidence";
import { factPatch, initialFields, decideFact, saveFact } from "../src/cards/fact-edit";
import { photoTargets, photoRequest, removePhoto, selectPhoto } from "../src/cards/photos";
import { previewPath, readPreview } from "../src/cards/reader";
import { needsIntroduction, draftPath, publishProfile, type DraftView } from "../src/use-draft";

const materialId = "795188ca-c0b2-488e-877b-2405cb6d0324";
const mediaId = "795188ca-c0b2-488e-877b-2405cb6d0325";
const image = { mediaId, alt: "河岸地图", fit: "contain", src: "/api/me/profile/media/" + mediaId };

function row(block: string, id = "f_7Kx2mP9q"): ProfileFact {
  return {
    id,
    block,
    role: "evidence",
    text: "步行地图",
    status: "draft",
    rev: 1,
    source: { kind: "user_edit" },
    eventId: null,
    audience: "event",
    aiUse: ["build"],
    data: { title: "步行地图", image },
  };
}
const profile = {
  facts: [
    { ...row("gallery"), role: "none" },
    row("projects", "f_7Kx2mP9r"),
    row("featured", "f_7Kx2mP9s"),
    row("experience", "f_7Kx2mP9t"),
    row("gallery", "f_7Kx2mP9u"),
    row("offers", "f_7Kx2mP9v"),
  ],
} as ProfileData;
const choice = { materialId, audience: "event" as const, caption: "河岸散步", others: false };
const slots = photoTargets(profile);

afterEach(() => vi.unstubAllGlobals());

it("活动编号仅用于制作和同场预览，不传给本人、访客预览或个人事实", async () => {
  const eventId = "42c1cf43-30bc-4850-a5c8-3d7c4905a8ae";
  const fact = row("projects");
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({
      owner_id: materialId,
      media_id: mediaId,
      fact_id: fact.id,
      draft_version: 3,
      published_no: 1,
      public_page: false,
    }),
  );
  vi.stubGlobal("fetch", request);
  await decideFact(fact.id, true, eventId);
  await decideFact(fact.id, false, eventId);
  await saveFact(fact, { fields: initialFields(fact), audience: "owner", aiUse: [] }, eventId);
  await selectPhoto(slots[0]!, choice, eventId);
  await removePhoto(slots[0]!, eventId);
  await publishProfile({ accountId: materialId, draftVersion: 2, publicPage: false, eventId });
  const paths = [
    "facts/confirm",
    "facts/reject",
    "facts/" + fact.id,
    "photos",
    "photos/" + mediaId,
    "publish",
  ];
  expect(request.mock.calls.map(([path]) => path)).toEqual(
    paths.map((path) => "/api/me/profile/" + path + "?event_id=" + eventId),
  );
  for (const [, init] of request.mock.calls) expect(String(init.body)).not.toContain(eventId);
  expect(previewPath("owner", "draft", eventId)).not.toContain("event_id");
  expect(previewPath("anyone", "draft", eventId)).not.toContain("event_id");
  expect(draftPath("cards/card/pick", eventId)).toBe(
    "/me/profile/cards/card/pick?event_id=" + eventId,
  );
  expect(draftPath("draft")).toBe("/me/profile/draft");
  expect(() => draftPath("draft", "no-such-event")).toThrow("活动编号");
});

it("头像、作品、精选项目、经历、照片墙有独立位置，不给供给配错图", () => {
  expect(slots.map((slot) => slot.purpose)).toEqual([
    "avatar",
    "project",
    "project",
    "experience",
    "gallery",
    "gallery",
  ]);
  expect(photoRequest(slots[0]!, choice)).toEqual({
    material_id: materialId,
    purpose: "avatar",
    audience: "event",
    replace_id: mediaId,
  });
  expect(photoRequest(slots[4]!, choice)).toMatchObject({
    caption: "河岸散步",
    fact_id: "f_7Kx2mP9u",
    replace_id: mediaId,
  });
  expect(photoRequest(slots[5]!, { ...choice, others: true })).toEqual({
    material_id: materialId,
    purpose: "gallery",
    audience: "event",
    caption: "河岸散步",
    others_confirmed: true,
  });
});

it.each([1, 2, 3])("作品或经历配图 %i 始终沿用条目范围，移除前核对旧编号", (index) => {
  const slot = slots[index]!;
  expect(photoRequest(slot, { ...choice, audience: "public" })).toEqual({
    material_id: materialId,
    replace_id: mediaId,
    purpose: slot.purpose,
    fact_id: slot.fact!.id,
  });
  expect(() => photoRequest({ ...slot, fact: undefined }, choice)).toThrow();
});

it("无效照片不提交，处理失败保留输入，可再次选择，移除只走本人照片接口", async () => {
  const requestMock = vi.fn(async (_path: string, _init: RequestInit) =>
    Response.json({ media_id: mediaId, fact_id: "f_7Kx2mP9q" }),
  );
  vi.stubGlobal("fetch", requestMock);
  await expect(selectPhoto(slots[0]!, { ...choice, materialId: "pending" })).rejects.toThrow();
  expect(requestMock).not.toHaveBeenCalled();
  requestMock.mockResolvedValueOnce(
    Response.json({ error: { message: "处理未完成" } }, { status: 409 }),
  );
  await expect(selectPhoto(slots[0]!, choice)).rejects.toThrow("处理未完成");
  await selectPhoto(slots[0]!, choice);
  expect(requestMock.mock.calls[0]![1].body).toBe(requestMock.mock.calls[1]![1].body);
  await removePhoto(slots[0]!);
  expect(requestMock.mock.calls[2]![0]).toBe("/api/me/profile/photos/" + mediaId);
  expect(requestMock.mock.calls[2]![1].method).toBe("DELETE");
});

it("改权限不顺带确认待核对内容，编辑正文同步更新展示字段，不回写受控图片或其他字段", () => {
  const fact = row("projects");
  const edit = { fields: initialFields(fact), audience: "owner" as const, aiUse: [] };
  expect(factPatch(fact, edit)).toEqual({ audience: "owner", aiUse: [] });
  edit.fields.title = "改好的地图";
  edit.fields.image = "unsafe";
  expect(factPatch(fact, edit)).toEqual({
    audience: "owner",
    aiUse: [],
    text: "改好的地图",
    data: { title: "改好的地图" },
  });
});

it("AI 推断、本人原话和材料来源分别标注，后来手改不抹去原始依据", () => {
  const item = {
    id: "f_7Kx2mP9q",
    edited: true,
    confirmed: true,
    source: { kind: "interview" as const, turn: 1 },
  };
  expect(originLabel({ ...item, origin: "inferred" })).toBe("AI 推断");
  expect(originLabel({ ...item, origin: "said" })).toBe("访谈原话");
  expect(
    originLabel({ ...item, origin: "material", source: { kind: "file", materialId } }),
  ).toContain("资料");
});

it("本人、同场和访客预览使用独立 URL，同场缺编号拒绝，响应不符不能降级到本人数据", async () => {
  expect(previewPath("event", "draft", materialId)).toBe(
    "/me/profile/preview?view=event&version=draft&event_id=" + materialId,
  );
  expect(() => previewPath("event", "draft")).toThrow();
  const path = previewPath("anyone", "draft", materialId);
  expect(path).not.toContain("event_id");
  const requestMock = vi.fn(async () =>
    Response.json({
      version: "draft",
      viewer: "anyone",
      profile: { ...profile, meta: { view: "owner" } },
    }),
  );
  vi.stubGlobal("fetch", requestMock);
  await expect(readPreview(path, AbortSignal.timeout(1000))).rejects.toThrow("读者范围");
});

it("快填或只确认供给不能发布，确认一句话或兴趣即可", () => {
  function missing(block: string, status: ProfileFact["status"]) {
    const draft = {
      readiness: { level: "thin" },
      profile: { facts: [{ ...row(block), status }] },
    } as DraftView;
    return needsIntroduction(draft);
  }
  expect(missing("offers", "confirmed")).toBe(true);
  expect(missing("interests", "draft")).toBe(true);
  expect(missing("interests", "confirmed")).toBe(false);
  expect(missing("cover", "confirmed")).toBe(false);
});
