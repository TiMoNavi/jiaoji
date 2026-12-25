/**
 * 按内容认文件类型，不信扩展名和浏览器报的类型。ZIP 只读目录，不解压。
 */
import { AppError } from "@jiaoji/server";

const MAX_ENTRIES = 2000;
const MAX_UNPACKED = 500 * 1024 * 1024;
const reject = (message: string): never => {
  throw new AppError("validation_failed", message);
};

/** ZIP 中央目录里的文件名；加密、超大、读不懂的直接拒收 */
export function zipEntries(bytes: Buffer): string[] {
  // 结尾记录最长 22 + 65535 字节
  const from = Math.max(0, bytes.length - 65_557);
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < from || end + 22 > bytes.length) reject("压缩包已损坏");
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff || count > MAX_ENTRIES) {
    reject("压缩包里的文件太多");
  }
  const names: string[] = [];
  let unpacked = 0;
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) {
      reject("压缩包已损坏");
    }
    if (bytes.readUInt16LE(offset + 8) & 1) reject("加密的压缩包无法扫描，请去掉密码再传");
    unpacked += bytes.readUInt32LE(offset + 24);
    if (unpacked > MAX_UNPACKED) reject("压缩包解开后太大");
    const name = bytes.readUInt16LE(offset + 28);
    names.push(bytes.toString("utf8", offset + 46, offset + 46 + name));
    offset += 46 + name + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return names;
}

const starts = (bytes: Buffer, ...magic: number[]) => magic.every((value, i) => bytes[i] === value);
const OOXML: Record<string, string> = {
  docx: "word/document.xml",
  pptx: "ppt/presentation.xml",
  xlsx: "xl/workbook.xml",
};

const CHECKS: Record<string, (bytes: Buffer, extension: string) => boolean> = {
  pdf: (b) => b.toString("latin1", 0, 5) === "%PDF-",
  png: (b) => starts(b, 0x89, 0x50, 0x4e, 0x47),
  jpg: (b) => starts(b, 0xff, 0xd8, 0xff),
  jpeg: (b) => starts(b, 0xff, 0xd8, 0xff),
  webp: (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
  doc: (b) => starts(b, 0xd0, 0xcf, 0x11, 0xe0),
  ppt: (b) => starts(b, 0xd0, 0xcf, 0x11, 0xe0),
  xls: (b) => starts(b, 0xd0, 0xcf, 0x11, 0xe0),
  zip: (b) => starts(b, 0x50, 0x4b) && zipEntries(b).length >= 0,
  docx: (b, e) => starts(b, 0x50, 0x4b) && zipEntries(b).includes(OOXML[e]!),
  pptx: (b, e) => starts(b, 0x50, 0x4b) && zipEntries(b).includes(OOXML[e]!),
  xlsx: (b, e) => starts(b, 0x50, 0x4b) && zipEntries(b).includes(OOXML[e]!),
  txt: isText,
  md: isText,
  csv: isText,
};

/** 没有 NUL 字节的就当文本；中文表格常见 GBK，不强求 UTF-8 */
function isText(bytes: Buffer) {
  return !bytes.includes(0);
}

export const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
export const supported = (name: string) => Object.hasOwn(CHECKS, extensionOf(name));

export function inspect(name: string, bytes: Buffer) {
  const extension = extensionOf(name);
  if (!CHECKS[extension]?.(bytes, extension)) reject("文件内容和扩展名对不上");
}
