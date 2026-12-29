// 网关和进程内路由使用相同的请求编码。图片必须保留原字节，不能按文字解码。
export function payload(body) {
  if (Buffer.isBuffer(body)) return { type: "image/png", data: body };
  return { type: "application/json", data: JSON.stringify(body) };
}

export async function responseData(response) {
  const type = response.headers.get("content-type");
  if (type?.startsWith("image/")) return Buffer.from(await response.arrayBuffer());
  return type?.includes("json") ? response.json() : response.text();
}
