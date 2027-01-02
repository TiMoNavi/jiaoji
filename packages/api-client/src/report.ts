import { ApiFailure } from "./api";
import { request } from "./transport";

function failure(status: number) {
  switch (status) {
    case 401:
      return new ApiFailure("unauthorized", "登录已失效，请重新登录后导出");
    case 403:
      return new ApiFailure("forbidden", "管理权限已撤销，不能查看或导出活动数据");
    case 404:
      return new ApiFailure("not_found", "没有这张表或活动已不可见，请刷新数据");
    case 410:
      return new ApiFailure("gone", "这场活动的明细已到期，只能查看汇总");
    default:
      return new ApiFailure("unavailable", "导出服务暂时不可用，请稍后重试");
  }
}

/** 不跟随登录页跳转，也不能把服务端返回的错误内容当作 CSV 保存。 */
export async function reportCsv(
  eventId: string,
  table: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const from =
    "/api/reports/events/" +
    encodeURIComponent(eventId) +
    "/export?table=" +
    encodeURIComponent(table);
  const timeout = AbortSignal.timeout(35_000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    stop.throwIfAborted();
    const response = await request(from, {
      signal: stop,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
    if (
      response.status !== 200 ||
      !/^text\/csv(?:\s*;|$)/i.test(response.headers.get("Content-Type") ?? "")
    ) {
      throw failure(response.status);
    }
    const file = await response.blob();
    stop.throwIfAborted();
    if (!file.size) throw failure(503);
    return file;
  } catch (error) {
    if (error instanceof ApiFailure) throw error;
    throw new ApiFailure(
      "network",
      timeout.aborted ? "导出超时，请稍后重试" : "导出中断，请检查网络后重试",
    );
  }
}
