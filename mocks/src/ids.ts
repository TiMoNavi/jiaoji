/**
 * 模拟数据用的确定性短 ID（格式与 newFactId / newBlockId 相同，便于快照和测试）。
 */
import { SHORT_ID_ALPHABET } from "@jiaoji/schema";

function suffix(n: number, len: number): string {
  let out = "";
  let x = n;
  for (let i = 0; i < len; i++) {
    out = SHORT_ID_ALPHABET[x % SHORT_ID_ALPHABET.length] + out;
    x = Math.floor(x / SHORT_ID_ALPHABET.length);
  }
  return out;
}

/** prefix 必须 5 个字符、只用短 ID 字母表中的字符；n 从 0 开始 */
export function mockFactId(prefix: string, n: number): string {
  return `f_${prefix}${suffix(n, 3)}`;
}

/** prefix 必须 3 个字符 */
export function mockBlockId(prefix: string, n: number): string {
  return `b_${prefix}${suffix(n, 3)}`;
}
