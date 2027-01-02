type Router = { push(path: string): void; replace(path: string): void };

export function publicPath(path: string) {
  return /^\/(?:$|(?:e|p)\/|(?:privacy|terms)(?:\/|$))/.test(path.split(/[?#]/, 1)[0] ?? "");
}

/** 不同站点使用同域普通跳转，同一站点继续由 Next 保留侧栏和滚动位置。 */
export function navigateTo(router: Router, path: string, action: "push" | "replace" = "push") {
  if (publicPath(window.location.pathname) === publicPath(path)) return router[action](path);
  if (action === "replace") return window.location.replace(path);
  window.location.assign(path);
}
