/**
 * 海报里的中文排版。SVG 不会自动换行，这里按字形估算宽度来断行，
 * 服务端和浏览器算出的结果一致。
 */

/** 一个字符大约占几个字号宽 */
function charWidth(char: string) {
  if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(char)) return 1;
  if (/[A-Z]/.test(char)) return 0.7;
  if (/[mw]/.test(char)) return 0.85;
  if (/[a-z0-9]/.test(char)) return 0.58;
  if (char === " ") return 0.3;
  return 0.45;
}

export function textWidth(text: string, size: number) {
  let total = 0;
  for (const char of text) total += charWidth(char);
  return total * size;
}

/** 汉字逐个可断，连续的字母数字算一个词 */
function tokens(text: string) {
  return text.match(/[A-Za-z0-9][A-Za-z0-9'._+-]*|\s+|[\s\S]/gu) ?? [];
}

const CANNOT_START = /^[，。、！？；：）》」』”’,.!?;:)\]]/;

/** 超过 maxLines 的部分截掉，末尾加省略号 */
export function wrapText(text: string, size: number, maxWidth: number, maxLines: number) {
  const lines: string[] = [];
  let line = "";
  for (const token of tokens(text.replace(/\s+/g, " ").trim())) {
    if (line && textWidth(line + token, size) > maxWidth && !CANNOT_START.test(token)) {
      lines.push(line.trimEnd());
      line = token.trimStart();
    } else {
      line += token;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1]!;
  while (last && textWidth(`${last}…`, size) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

export function truncate(text: string, size: number, maxWidth: number) {
  return wrapText(text, size, maxWidth, 1)[0] ?? "";
}

/** 把标题分成长度接近的几行 */
function balance(text: string, count: number) {
  const parts = tokens(text);
  const target = textWidth(text, 1) / count;
  const lines: string[] = [];
  let line = "";
  for (const part of parts) {
    const full = lines.length < count - 1 && textWidth(line, 1) >= target - 0.01;
    if (full && !CANNOT_START.test(part)) {
      lines.push(line.trim());
      line = "";
    }
    line += part;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

/** 标题尽量大：先试一行，再试两行、三行 */
export function fitTitle(title: string, maxWidth: number, largest: number) {
  for (const [count, smallest] of [
    [1, 44],
    [2, 36],
    [3, 24],
  ] as const) {
    const lines = balance(title, count);
    const widest = Math.max(...lines.map((line) => textWidth(line, 1)), 1);
    const size = Math.min(largest, Math.floor(maxWidth / widest));
    if (size >= smallest) return { lines, size };
  }
  return { lines: wrapText(title, 24, maxWidth, 3), size: 24 };
}
