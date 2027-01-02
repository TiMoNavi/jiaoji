import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { ContactCodeKind } from "@jiaoji/schema";

// 图片额外绑定归属和种类，不能把另一项的密文当作本项图片打开。
const imageContext = (userId: string, kind: ContactCodeKind) =>
  Buffer.from(JSON.stringify(["contact-qr", userId, kind]));

/**
 * 文字和新上传的二维码使用 AES-256-GCM。历史图片由本人首次确认受众时转存为密文。
 * 格式：12 字节随机数 + 16 字节认证标签 + 密文。密钥由环境变量 CONTACT_ENCRYPTION_KEY 派生。
 * 这是单密钥的版本；信封加密（每人一把数据密钥）留给任务 24。
 */
export function createSealer(secret: string) {
  if (secret.length < 32) throw new Error("CONTACT_ENCRYPTION_KEY 至少需要 32 个字符");
  const key = createHash("sha256").update(secret).digest();
  function seal(plain: Uint8Array, context?: Buffer) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    if (context) cipher.setAAD(context);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }
  function open(sealed: Uint8Array, context?: Buffer) {
    const bytes = Buffer.from(sealed);
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    if (context) decipher.setAAD(context);
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  }
  return {
    seal: (plain: string) => seal(Buffer.from(plain, "utf8")),
    open: (sealed: Uint8Array) => open(sealed).toString("utf8"),
    sealCode: (userId: string, kind: ContactCodeKind, bytes: Uint8Array) =>
      seal(bytes, imageContext(userId, kind)),
    openCode: (userId: string, kind: ContactCodeKind, bytes: Uint8Array) =>
      open(bytes, imageContext(userId, kind)),
  };
}

export type Sealer = ReturnType<typeof createSealer>;
