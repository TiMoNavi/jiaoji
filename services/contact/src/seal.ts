import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * 联系方式在库里是密文（AES-256-GCM）：数据库和备份泄露也看不到原文。
 * 格式：12 字节随机数 + 16 字节认证标签 + 密文。密钥由环境变量 CONTACT_ENCRYPTION_KEY 派生。
 * 这是单密钥的版本；信封加密（每人一把数据密钥）留给任务 24。
 */
export function createSealer(secret: string) {
  if (secret.length < 32) throw new Error("CONTACT_ENCRYPTION_KEY 至少需要 32 个字符");
  const key = createHash("sha256").update(secret).digest();
  return {
    seal(plain: string): Uint8Array {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    open(sealed: Uint8Array): string {
      const bytes = Buffer.from(sealed);
      const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(
        "utf8",
      );
    },
  };
}

export type Sealer = ReturnType<typeof createSealer>;
