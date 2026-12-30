import { parsePosterTarget, posterPath } from "@jiaoji/web-kit/poster";

const key = (code: string) => "jiaoji-poster:" + code;

/** 只留本站定位所需的板块、实例和对象，不复制原网址和报名资料。 */
function forPoster(code: string, url: URL) {
  if (url.pathname.replace(/\/$/, "").toUpperCase() !== "/E/" + code) return;
  const poster = parsePosterTarget(url);
  if (poster) return posterPath(code, poster);
  if (poster === null && /^#[a-z][a-z0-9_]{0,40}$/.test(url.hash))
    return "/e/" + code + "?poster=1" + url.hash;
}

export function rememberPoster(code: string) {
  const path = forPoster(code, new URL(window.location.href));
  try {
    if (path) sessionStorage.setItem(key(code), path);
    else sessionStorage.removeItem(key(code));
  } catch {
    // 禁用存储时仍可登录报名，入场后需要再扫一次。
  }
  return !!path;
}

export function posterReturn(code: string, url: URL, consume = false) {
  const direct = forPoster(code, url);
  try {
    const saved = sessionStorage.getItem(key(code));
    if (consume) sessionStorage.removeItem(key(code));
    if (direct || !saved || url.hash || [...url.searchParams.keys()].some((k) => k !== "join"))
      return direct;
    const parsed = new URL(saved, url.origin);
    if (parsed.origin === url.origin && saved === forPoster(code, parsed)) return saved;
  } catch {
    // 旧记录或不能读取存储时只使用当前地址。
  }
  return direct;
}
