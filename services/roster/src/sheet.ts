/**
 * 读主办方的表：CSV（UTF-8 或 GBK）和 xlsx 的第一个工作表。只取文字，公式取缓存的结果。
 */
import { ROSTER_MAX_ROWS } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { inflateRawSync } from "node:zlib";

const bad = (message: string): never => {
  throw new AppError("validation_failed", message);
};
/** 解开后超过这个大小不读，防压缩炸弹 */
const MAX_PART = 30 * 1024 * 1024;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (quoted) bad("CSV 的引号未闭合，请检查表格后再导入");
  if (cell !== "" || row.length) rows.push([...row, cell]);
  return rows;
}

function decodeCsv(bytes: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gbk").decode(bytes);
  }
}

/** ZIP 里指定的几个部件 */
function parts(bytes: Buffer, wanted: (name: string) => boolean) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > bytes.length) bad("这个 xlsx 文件读不出来");
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const found = new Map<string, string>();
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) {
      bad("这个 xlsx 文件读不出来");
    }
    const method = bytes.readUInt16LE(offset + 10);
    const size = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (wanted(name)) {
      const data = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const raw = bytes.subarray(data, data + size);
      const content = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: MAX_PART });
      found.set(name, content.toString("utf8"));
    }
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return found;
}

const unescape = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1] === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return String.fromCodePoint(code);
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[entity.toLowerCase()]!;
  });

/** 一个单元格或共享字符串里的全部文字（跳过拼音注音） */
const texts = (xml: string) =>
  [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((match) => unescape(match[1]!))
    .join("");

const column = (ref: string) =>
  [...(/^[A-Z]+/.exec(ref)?.[0] ?? "A")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function parseXlsx(bytes: Buffer): string[][] {
  const found = parts(
    bytes,
    (name) => name === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet1\.xml$/.test(name),
  );
  const sheet = found.get("xl/worksheets/sheet1.xml") ?? bad("表里没有第一个工作表");
  const shared = [
    ...(found.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g),
  ].map((match) => texts(match[1]!));
  const rows: string[][] = [];
  for (const [, body] of sheet.matchAll(/<row[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: string[] = [];
    for (const [, attributes, inner = ""] of (body ?? "").matchAll(
      /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const at = column(/r="([A-Z]+)\d+"/.exec(attributes!)?.[1] ?? "");
      const type = /t="(\w+)"/.exec(attributes!)?.[1];
      const value = unescape(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
      // 太靠右的列不要，免得一个单元格撑出几万列
      if (at > 60) continue;
      while (row.length < at) row.push("");
      row[at] =
        type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? texts(inner) : value;
    }
    rows.push(row);
  }
  return rows;
}

function validateColumns(columns: string[], rows: string[][]) {
  const names = columns.filter(Boolean);
  if (new Set(names).size !== names.length) bad("列名重复，请把每一列改为不同的名称后再导入");
  if (rows.some((row) => row.some((value, index) => value && !columns[index])))
    bad("有数据的列缺少列名，请补齐第一行后再导入");
}

/** 第一行是列名；空行丢掉 */
export function readSheet(filename: string, bytes: Buffer) {
  const extension = filename.toLowerCase().split(".").pop();
  if (extension !== "csv" && extension !== "xlsx") bad("只支持 .xlsx 和 .csv");
  const all =
    extension === "csv" ? parseCsv(decodeCsv(bytes).replace(/^\uFEFF/, "")) : parseXlsx(bytes);
  const [header = [], ...rest] = all.map((row) => row.map((cell) => cell.trim()));
  const rows = rest.filter((row) => row.some(Boolean));
  if (!header.some(Boolean) || !rows.length) bad("表里没有数据");
  if (rows.length > ROSTER_MAX_ROWS) bad(`一次最多导入 ${ROSTER_MAX_ROWS} 行`);
  validateColumns(header, rows);
  return { columns: header, rows };
}
