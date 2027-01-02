import { posterReturn, rememberPoster } from "./poster-route";

const storageKey = (code: string) => `jiaoji-roster-link:${code}`;
const validToken = (value: string | null) =>
  value && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : "";

export function clearRosterLink(code: string) {
  try {
    sessionStorage.removeItem(storageKey(code));
  } catch {
    // 浏览器禁止临时存储时不影响从海报进入活动。
  }
}

/** 保留本站登录回跳所需的名单令牌，立即从地址栏移除。 */
export function rememberRosterLink(code: string) {
  const url = new URL(window.location.href);
  if (url.searchParams.has("poster") || posterReturn(code, url)) {
    // 名单入口的挂载早于登录按钮。混合链接去掉令牌后也不能变成合法的海报。
    if (url.searchParams.has("roster")) {
      url.search = "?poster=1";
      window.history.replaceState(window.history.state, "", url);
    }
    clearRosterLink(code);
    return "";
  }
  if (url.searchParams.has("roster")) {
    const token = validToken(url.searchParams.get("roster"));
    try {
      if (token) sessionStorage.setItem(storageKey(code), token);
      else clearRosterLink(code);
    } catch {
      return token;
    } finally {
      url.searchParams.delete("roster");
      window.history.replaceState(window.history.state, "", url);
    }
  }
  try {
    return validToken(sessionStorage.getItem(storageKey(code)));
  } catch {
    return "";
  }
}

export function startFromInvite(code: string) {
  const params = new URLSearchParams({ code });
  const roster = rememberPoster(code) ? "" : rememberRosterLink(code);
  if (roster) params.set("roster", roster);
  window.location.assign("/start?" + params);
}

export function refreshInvitation(code: string) {
  const poster = posterReturn(code, new URL(window.location.href));
  window.location.replace(poster ?? "/e/" + encodeURIComponent(code));
}

/** 已经入场的页面不会再挂载名单和报名表。不要把回跳参数留在分享地址里。 */
export function finishAdmission(code: string) {
  const url = new URL(window.location.href);
  const poster = posterReturn(code, url, true);
  if (poster) window.history.replaceState(window.history.state, "", poster);
  else if (url.searchParams.has("join") || url.searchParams.has("roster")) {
    url.searchParams.delete("join");
    url.searchParams.delete("roster");
    window.history.replaceState(window.history.state, "", url);
  }
  try {
    clearRosterLink(code);
  } catch {
    // 浏览器禁用存储时既没有可读取的暂存链接，也不应影响已入场成员。
  }
}
