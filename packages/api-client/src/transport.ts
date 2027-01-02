/** 保持浏览器和服务端各自的 fetch 实例，支持框架包装、流式读取与信号取消。 */
export function request(url: string, init?: RequestInit): Promise<Response> {
  return init === undefined ? fetch(url) : fetch(url, init);
}
