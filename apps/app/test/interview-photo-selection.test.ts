import { expect, it } from "vitest";
import type { PhotoTarget } from "@jiaoji/feature-profile/panel";
import {
  materialAfterRemoval,
  photoSelection,
  resolvePhotoSelection,
} from "../lib/interview-photo-selection";

const image = {
  mediaId: "0e8bc2d2-43ad-4dc4-b50f-a7fb350797ae",
  alt: "折页路线图",
  fit: "contain" as const,
};
const portrait: PhotoTarget = { key: "avatar", purpose: "avatar", label: "说明书头像" };
const gallery: PhotoTarget = { key: "gallery", purpose: "gallery", label: "照片墙 · 新增一张" };
const map = { ...gallery, key: "f_MAPRVERA", label: "照片墙 · 地图", image };
const walk = { ...gallery, key: "f_MAPRVERB", label: "照片墙 · 散步", image };
const project: PhotoTarget = { key: "f_MAPRVERC", purpose: "project", label: "作品", image };
const material = { id: "2d398000-90e8-466a-a033-03016875a1aa" };

it("移除上传失败的照片不再回选上一次上传，保留手选素材和另一次上传", () => {
  expect(materialAfterRemoval("upload", 3, 3)).toBeUndefined();
  expect(materialAfterRemoval(material, 3, 3)).toBe(material);
  expect(materialAfterRemoval("upload", 2, 3)).toBe("upload");
});

it.each([[], [walk]])("移除照片墙图片后回到新增，不沿用旧素材或误选头像 %#", (...other) => {
  const slots = [portrait, ...other, gallery];
  const selected = photoSelection(map, material);
  const { slot, selection } = resolvePhotoSelection(slots, selected);
  expect(slot).toBe(gallery);
  expect(selection.material).toBeUndefined();
  expect(resolvePhotoSelection([portrait, map, gallery], selection).slot).toBe(gallery);
});

it("上传时目的地消失不再自动勾选上传结果，同类有空位则优先选空位", () => {
  const another = { ...project, key: "f_MAPRVERD" };
  const blank = { ...project, key: "f_MAPRVERE", image: undefined };
  const selected = photoSelection(project, "upload");
  const current = resolvePhotoSelection([portrait, another, blank, gallery], selected);
  expect(current.slot).toBe(blank);
  expect(current.selection.material).toBeUndefined();
  expect(resolvePhotoSelection([portrait, another, gallery], selected).slot).toBe(another);
});

it("同类已无可选位置，回到默认位置也不能把上次的素材用作头像", () => {
  const selected = photoSelection(project, material);
  const current = resolvePhotoSelection([portrait, gallery], selected);
  expect(current.slot).toBe(portrait);
  expect(current.selection.material).toBeUndefined();
});

it("作品仍在但配图已移除，保留作品位置，清掉自动选择和替换目标", () => {
  const blank = { ...project, image: undefined };
  const current = resolvePhotoSelection(
    [portrait, blank, gallery],
    photoSelection(project, "upload"),
  );
  expect(current.slot).toBe(blank);
  expect(current.selection).toEqual(photoSelection(blank));
});

it("草稿刷新仅更新标签或列表顺序时，保留选中的照片和新标签", () => {
  const updated = { ...map, label: "照片墙 · 试走地图" };
  const selected = photoSelection(map, material);
  const current = resolvePhotoSelection([portrait, walk, updated, gallery], selected);
  expect(current.slot).toBe(updated);
  expect(current.selection).toBe(selected);
});
