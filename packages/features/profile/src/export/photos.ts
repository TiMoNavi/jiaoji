import { fetchVisitorImage, visitorPhoto } from "@jiaoji/api-client";
import { ImageRef } from "@jiaoji/schema";
import type { Publication } from "../publication";

function dataUrl(bytes: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(bytes);
  });
}

async function readPhoto(path: string) {
  const bytes = await fetchVisitorImage(path);
  if (!bytes) return null;
  const photo = new Image();
  photo.src = await dataUrl(bytes);
  return photo.decode().then(
    () => photo.src,
    () => null,
  );
}

// 每次导出只在内存中复用同一张公开图。本人页面能看到的普通 <img> 可能带有登录态。
export async function inlinePhotos({ profile }: Publication) {
  const images = new Map<string, Promise<string | null>>();
  const load = (path: string) => {
    if (visitorPhoto(path)?.handle !== profile.owner.handle) throw new Error("照片无权公开");
    const source = images.get(path) ?? readPhoto(path);
    images.set(path, source);
    return source;
  };
  const copy = structuredClone(profile);
  const avatar = copy.owner.avatar;
  if (avatar?.src) {
    const src = await load(avatar.src);
    copy.owner.avatar = src ? { ...avatar, src } : undefined;
  }
  await Promise.all(
    copy.facts.map(async ({ data }) => {
      const image = ImageRef.safeParse(data.image).data;
      if (!image?.src) return;
      const src = await load(image.src);
      if (!src) throw new Error("照片未能读取");
      data.image = { ...image, src };
    }),
  );
  return copy;
}

export async function preparePaperImages(root: HTMLElement) {
  const images = [...root.querySelectorAll("img")];
  await Promise.all(
    images.map(async (image) => {
      const path = image.getAttribute("src") ?? "";
      if (!/^data:image\/(?:webp|png|jpeg);base64,/i.test(path)) {
        const src = path.startsWith("/avatars/") && (await readPhoto(path));
        if (!src) throw new Error("插图未能读取");
        image.src = src;
      }
      image.loading = "eager";
      image.decoding = "sync";
      await image.decode();
      if (!image.naturalWidth) throw new Error("照片未能加载");
    }),
  );
}
