import {
  fetchVisitorImage,
  fetchVisitorPage,
  visitorFallback,
  visitorPhoto,
} from "@jiaoji/api-client";
import { ProfileMeta, ProfileOwner } from "@jiaoji/schema";
import {
  descriptionFor,
  posterHandle,
  posterModel,
  visibleCredits,
  type PosterSource,
} from "./model";

type Portrait = { path: string; png: string };
export type Portraits = ReadonlyMap<string, Portrait>;
const size = 120;

/** 居中裁方并只取像素，原图的元数据、文件名、账号地址都不进成图。 */
function thumbnail(bitmap: ImageBitmap) {
  const { width, height } = bitmap;
  const edge = Math.min(width, height);
  if (!edge || Math.max(width, height) > 4096) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(bitmap, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, size, size);
  const png = canvas.toDataURL("image/png");
  return png.startsWith("data:image/png;base64,") ? png : undefined;
}

async function pixels(path: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const bytes = await fetchVisitorImage(path);
  signal.throwIfAborted();
  const limit = path === visitorFallback ? 1024 * 1024 : 256 * 1024;
  if (!bytes?.size || bytes.size > limit) return;
  const bitmap = await createImageBitmap(bytes).catch(() => null);
  if (!bitmap) return;
  try {
    return thumbnail(bitmap);
  } finally {
    bitmap.close();
  }
}

/** 无版本的账号路径只用于定位匿名主页，不能直接读图。只认公开版 owner.avatar 指定的本人的图。 */
async function publicAvatar(account: string) {
  const handle = posterHandle(account);
  if (!handle) return;
  const page = await fetchVisitorPage(handle).catch(() => null);
  if (!page || typeof page !== "object" || !("scope" in page) || page.scope !== "global") return;
  if (!("owner" in page) || !("meta" in page)) return;
  const meta = ProfileMeta.safeParse(page.meta).data;
  if (
    meta?.view !== "anyone" ||
    meta.draftVersion !== undefined ||
    !meta.publishedNo ||
    !meta.updatedAt
  )
    return;
  const owner = ProfileOwner.safeParse(page.owner).data;
  if (owner?.handle !== handle || !owner.avatar?.src) return;
  const { src, mediaId } = owner.avatar;
  const target = visitorPhoto(src);
  if (target?.handle !== handle || target.mediaId !== mediaId) return;
  if (mediaId || src === account) return src;
}

async function portrait(account: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const path = account === visitorFallback ? visitorFallback : await publicAvatar(account);
  if (!path) return;
  const png = await pixels(path, signal);
  if (png) return { path, png };
}

async function inPairs(paths: string[], load: (path: string) => Promise<void>) {
  for (let index = 0; index < paths.length; index += 2)
    await Promise.all(paths.slice(index, index + 2).map(load));
}

/** 仅在这一次生成中复用。公开头像失效时改用卡通图，不以登录态再次尝试。 */
export async function preparePortraits(
  source: PosterSource,
  signal: AbortSignal,
): Promise<Portraits> {
  const images = new Map<string, Portrait>();
  if (!source.credits?.length) return images;
  const model = posterModel(source, descriptionFor(source.host));
  const paths = new Set(visibleCredits(model).map((person) => person.avatar));
  await inPairs(
    [...paths].filter((path) => path !== undefined),
    async (path) => {
      const image = await portrait(path, signal);
      if (image) images.set(path, image);
    },
  );
  if (images.size < paths.size) {
    const image = await portrait(visitorFallback, signal);
    if (!image) throw Error("默认头像暂时打不开，请重新生成海报");
    images.set(visitorFallback, image);
  }
  return images;
}

/** 账号版本未变时也可能已撤回公开许可。下载前按匿名读者重新核对实际印出的头像。 */
export async function verifyPortraits(images: Portraits, signal: AbortSignal) {
  await inPairs([...images.keys()], async (path) => {
    if (path === visitorFallback) return;
    const latest = await portrait(path, signal);
    const prior = images.get(path);
    if (!latest || latest.path !== prior?.path || latest.png !== prior.png)
      throw Error("海报头像已变化，请重新生成");
  });
}
