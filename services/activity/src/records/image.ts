import { crc32, inflateSync } from "node:zlib";
import { AppError } from "@jiaoji/server";
import type { RecordConfig } from "@jiaoji/schema";

const prefix = "data:image/png;base64,";
const signature = Buffer.from("89504e470d0a1a0a", "hex");
const sizes = new Map([
  ["sRGB", 1],
  ["gAMA", 4],
  ["cHRM", 32],
  ["pHYs", 9],
]);
const invalid = () => new AppError("validation_failed", "请重新选择本地图片，压缩后不能超过 96 KB");

function pngParts(bytes: Buffer) {
  if (!bytes.subarray(0, 8).equals(signature)) throw invalid();
  const chunks: Buffer[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(pos);
    const end = pos + 8 + length;
    if (end + 4 > bytes.length) throw invalid();
    const name = bytes.toString("latin1", pos + 4, pos + 8);
    if (crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end)) throw invalid();
    if (pos === 8) {
      if (name !== "IHDR" || length !== 13) throw invalid();
    } else if (name === "IDAT") chunks.push(bytes.subarray(pos + 8, end));
    else if (name === "IEND" && length === 0 && end + 4 === bytes.length && chunks.length)
      return Buffer.concat(chunks);
    else if (chunks.length || sizes.get(name) !== length) throw invalid();
    pos = end + 4;
  }
  throw invalid();
}

// 浏览器将原图重新绘制为不交错的 8 位 RGB/RGBA PNG，不接收脚本、文字块或其他图片格式。
export function validateImage(value: string) {
  if (!value.startsWith(prefix) || value.length > prefix.length + 131072) throw invalid();
  const payload = value.slice(prefix.length);
  const bytes = Buffer.from(payload, "base64");
  if (bytes.toString("base64") !== payload || bytes.length > 96 * 1024) throw invalid();
  const compressed = pngParts(bytes);
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (!width || !height || width > 1024 || height > 1024) throw invalid();
  if (bytes[24] !== 8 || (bytes[25] !== 2 && bytes[25] !== 6) || bytes.readUIntBE(26, 3))
    throw invalid();
  const stride = 1 + width * (bytes[25] === 2 ? 3 : 4);
  try {
    const raw = inflateSync(compressed, { maxOutputLength: stride * height });
    if (raw.length !== stride * height) throw invalid();
    for (let row = 0; row < raw.length; row += stride) if (raw[row]! > 4) throw invalid();
  } catch {
    throw invalid();
  }
}

export function manageSettings(config: RecordConfig): RecordConfig {
  return config.image ? { ...config, image: "stored" } : config;
}

export function mergeSettings(previous: RecordConfig, input: unknown) {
  if (!input || typeof input !== "object" || !("image" in input) || input.image !== "stored")
    return input;
  if (!previous.image) throw invalid();
  return { ...input, image: previous.image };
}
