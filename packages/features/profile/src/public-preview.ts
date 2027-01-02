import type { ProfileData } from "@jiaoji/schema";
import { publicationFor, type Publication } from "./publication";

/** 只允许首屏的匿名版本与获准查看的同一发布版关联，不能把登录后追加的资料写进网页预览。 */
export function pagePreview(profile: ProfileData, initial?: ProfileData | null) {
  if (profile.meta.view === "anyone") return publicationFor(profile);
  if (
    !initial ||
    initial.owner.handle !== profile.owner.handle ||
    initial.meta.publishedNo !== profile.meta.publishedNo ||
    initial.meta.updatedAt !== profile.meta.updatedAt
  )
    return null;
  return publicationFor(initial);
}

// 浏览器可能从往返缓存恢复整页，正文重新核对时，标签页、系统分享也要同步清空旧摘要。
export function syncPreview(release: Publication | null, origin = location.origin) {
  const set = (selector: string, value = "") => {
    for (const node of document.querySelectorAll<HTMLMetaElement>(selector)) node.content = value;
  };
  const title = release?.data.name;
  const description = release?.data.opening;
  const image = release?.data.avatar;
  document.title = (title || "个人主页") + " · 交集";
  set('meta[property="og:title"],meta[name="twitter:title"]', title);
  set(
    'meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]',
    description,
  );
  set('meta[property="og:image"],meta[name="twitter:image"]', image && new URL(image, origin).href);
  set('meta[property="og:url"]', release ? origin + release.path : "");
}
