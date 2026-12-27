import type { Metadata } from "next";
import { fetchVisitorPage } from "@jiaoji/api-client";
import { publicationFor, type Publication } from "@jiaoji/feature-profile/publication";

export async function loadPreview(handle: string) {
  const origin = process.env.API_ORIGIN ?? "http://127.0.0.1:4200";
  try {
    const release = publicationFor(await fetchVisitorPage(handle, origin));
    return release?.profile.owner.handle === handle ? release : null;
  } catch {
    // 未读到本次可见版时，不保留任何旧预览。页面会再次核对并提供重试入口。
    return null;
  }
}

function httpOrigin(value: string) {
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password)
      return url.origin;
  } catch {
    // 无效的地址不能进入预览；转发头不可用时再核对本站地址。
  }
}

export function publicOrigin(request: Pick<Headers, "get">, configured?: string) {
  if (configured) return httpOrigin(configured);
  const first = (name: string) => request.get(name)?.split(",")[0]?.trim();
  const proto = first("x-forwarded-proto") === "https" ? "https" : "http";
  // 分区前端的公开图片在应用入口上，不能把链接直接指向内部站点端口。
  for (const host of [first("x-forwarded-host"), first("host")]) {
    if (!host || /[\\/?#@\s]/.test(host)) continue;
    const origin = httpOrigin(proto + "://" + host);
    if (origin) return origin;
  }
}

export function previewMetadata(release: Publication | null, origin?: string): Metadata {
  const privacy = {
    robots: { index: false, follow: false, noarchive: true },
    referrer: "no-referrer" as const,
  };
  const site = origin && httpOrigin(origin);
  if (!release || !site) return { title: "个人主页 · 交集", ...privacy };
  const { data, path } = release;
  const title = data.name;
  const description = data.opening;
  const image = new URL(data.avatar!, site).href;
  return {
    title: title + " · 交集",
    description,
    ...privacy,
    openGraph: {
      type: "profile",
      title,
      description,
      url: new URL(path, site).href,
      images: [{ url: image }],
    },
    twitter: { card: "summary", title, description, images: [image] },
  };
}
