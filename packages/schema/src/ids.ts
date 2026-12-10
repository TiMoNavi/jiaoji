/**
 * 短 ID 与 handle 规则。决定见 docs/design/10-decisions.md D9、D4。
 *
 * 事实 ID：`f_` + 8 位字符，字母表去掉了易混淆的 0 O o 1 I l。
 *   - 会出现在模型上下文、推荐理由和画布中，所以要短；
 *   - 字母表 56 个字符，56^8 ≈ 9.7×10^13，单库主键冲突概率极低；写入时主键冲突就重新生成。
 * 积木实例 ID：`b_` + 6 位，只需在一份版式内唯一。
 * 素材临时 ID（propose 中引用同一批新增的事实）：`t_` + 任意 1–16 位字母数字。
 */
import { z } from "zod";

export const SHORT_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";

const ALPHABET_CLASS = "[23456789A-HJ-NP-Za-km-np-z]";

export const FACT_ID_PATTERN = new RegExp(`^f_${ALPHABET_CLASS}{8}$`);
export const BLOCK_ID_PATTERN = new RegExp(`^b_${ALPHABET_CLASS}{6}$`);
export const TEMP_ID_PATTERN = /^t_[A-Za-z0-9]{1,16}$/;

export const FactId = z
  .string()
  .regex(FACT_ID_PATTERN)
  .meta({ id: "FactId", description: "事实短 ID：f_ + 8 位（去掉易混淆字符），例如 f_7Kx2mP9q" });
export type FactId = z.infer<typeof FactId>;

export const BlockId = z
  .string()
  .regex(BLOCK_ID_PATTERN)
  .meta({ id: "BlockId", description: "积木实例 ID：b_ + 6 位，例如 b_3hTq8w" });
export type BlockId = z.infer<typeof BlockId>;

export const TempId = z
  .string()
  .regex(TEMP_ID_PATTERN)
  .meta({ id: "TempId", description: "同一次 propose 中新事实的临时引用，例如 t_1" });

function randomChars(n: number): string {
  const bytes = new Uint8Array(n);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  const size = SHORT_ID_ALPHABET.length;
  // 字母表长度不整除 256，用拒绝采样避免偏差
  const limit = size * Math.floor(256 / size);
  let i = 0;
  while (out.length < n) {
    if (i >= bytes.length) {
      globalThis.crypto.getRandomValues(bytes);
      i = 0;
    }
    const b = bytes[i++]!;
    if (b < limit) out += SHORT_ID_ALPHABET[b % size];
  }
  return out;
}

export function newFactId(): FactId {
  return `f_${randomChars(8)}`;
}

export function newBlockId(): BlockId {
  return `b_${randomChars(6)}`;
}

/* ---------------------------------- handle（D4） ---------------------------------- */

export const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,22})[a-z0-9]$/;

/** 保留词：不能用作 handle。11 可以追加，追加时同步更新 CHANGELOG */
export const RESERVED_HANDLES: readonly string[] = [
  "admin",
  "api",
  "app",
  "e",
  "p",
  "mcp",
  "me",
  "login",
  "logout",
  "signup",
  "settings",
  "account",
  "help",
  "about",
  "privacy",
  "terms",
  "static",
  "assets",
  "dev",
  "www",
  "jiaoji",
  "official",
  "support",
  "root",
  "system",
  "null",
  "undefined",
];

export const Handle = z
  .string()
  .min(3)
  .max(24)
  .regex(HANDLE_PATTERN, "3–24 位，只能用小写字母、数字和连字符，不能以连字符开头或结尾")
  .refine((h) => !h.includes("--"), "不能有连续的连字符")
  .refine((h) => !RESERVED_HANDLES.includes(h), "这是保留地址")
  .meta({ id: "Handle", description: "主页地址，例如 amber-7k2q（D4）" });
export type Handle = z.infer<typeof Handle>;
