import { FILE_MAX_BYTES, type StoredFile } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";

const unavailable = () => new AppError("unavailable", "附件暂时无法下载，请稍后重试");

function limitBytes(expected: number) {
  let received = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > expected) throw unavailable();
      controller.enqueue(chunk);
    },
    flush() {
      if (received !== expected) throw unavailable();
    },
  });
}

async function checkedResponse(url: string, size: number, signal: AbortSignal) {
  try {
    const address = new URL(url);
    if (!["http:", "https:"].includes(address.protocol)) throw unavailable();
    const response = await fetch(address, {
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
      cache: "no-store",
      headers: { "Accept-Encoding": "identity" },
    });
    const length = response.headers.get("content-length");
    const encoding = response.headers.get("content-encoding");
    if (
      response.status !== 200 ||
      response.redirected ||
      !response.body ||
      (encoding && encoding !== "identity") ||
      (length !== null && Number(length) !== size)
    ) {
      await response.body?.cancel();
      throw unavailable();
    }
    return response.body.pipeThrough(limitBytes(size));
  } catch {
    throw unavailable();
  }
}

// 只接收 file 内部接口签发的地址，不转发用户请求头、对象存储响应头或跳转。
export async function download(
  url: string,
  file: Pick<StoredFile, "name" | "size">,
  signal: AbortSignal,
) {
  if (file.size < 1 || file.size > FILE_MAX_BYTES) throw unavailable();
  const name = Buffer.from(file.name)
    .toString("utf8")
    .replace(/[\\/\r\n]/g, "_");
  const filename = encodeURIComponent(name).replace(
    /['()*]/g,
    (value) => "%" + value.charCodeAt(0).toString(16),
  );
  const body = await checkedResponse(url, file.size, signal);
  return new Response(body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(file.size),
      "Content-Disposition": "attachment; filename*=UTF-8''" + filename,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
