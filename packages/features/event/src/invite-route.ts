const storageKey = (code: string) => `jiaoji-roster-link:${code}`;
const validToken = (value: string | null) =>
  value && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : "";

export function clearRosterLink(code: string) {
  sessionStorage.removeItem(storageKey(code));
}

/** 保留本站登录回跳所需的名单令牌，立即从地址栏移除。 */
export function rememberRosterLink(code: string) {
  const url = new URL(window.location.href);
  if (url.searchParams.has("roster")) {
    const token = validToken(url.searchParams.get("roster"));
    if (token) sessionStorage.setItem(storageKey(code), token);
    else clearRosterLink(code);
    url.searchParams.delete("roster");
    window.history.replaceState(window.history.state, "", url);
  }
  return validToken(sessionStorage.getItem(storageKey(code)));
}

export function startFromInvite(code: string) {
  const params = new URLSearchParams({ code });
  const roster = rememberRosterLink(code);
  if (roster) params.set("roster", roster);
  window.location.assign("/start?" + params);
}

export function refreshInvitation(code: string) {
  window.location.replace("/e/" + encodeURIComponent(code));
}
