import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";
import {
  createMemoryObjectStore,
  createObjectStoreFromEnv,
  createS3ObjectStore,
} from "../src/storage";

const config = {
  endpoint: "http://storage.test",
  bucket: "private",
  region: "us-east-1",
  accessKeyId: "id",
  secretAccessKey: "secret",
};

describe("对象存储", () => {
  it("内存实现：存、取、删", async () => {
    const store = createMemoryObjectStore();
    await store.put("a/1.jpg", new Uint8Array([1, 2, 3]), "image/jpeg");
    expect(await store.get("a/1.jpg")).toEqual({
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "image/jpeg",
    });
    expect(await store.get("a/2.jpg")).toBeNull();
    await store.delete(["a/1.jpg", "不存在的"]);
    expect(store.keys()).toEqual([]);
  });

  it("S3 实现：按桶和 key 读写，不存在返回 null，删除分批", async () => {
    const sent: unknown[] = [];
    const client = {
      async send(command: unknown) {
        sent.push(command);
        if (command instanceof GetObjectCommand) {
          if (command.input.Key === "missing")
            throw Object.assign(new Error("nope"), { name: "NoSuchKey" });
          if (command.input.Key === "boom")
            throw Object.assign(new Error("down"), { name: "InternalError" });
          return {
            Body: (async function* () {
              yield new Uint8Array([9, 8]);
              yield new Uint8Array([7]);
            })(),
            ContentType: "image/png",
          };
        }
        return {};
      },
    };
    const store = createS3ObjectStore(config, client as never);

    await store.put("k", new Uint8Array([1]), "image/jpeg");
    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect((sent[0] as PutObjectCommand).input).toMatchObject({
      Bucket: "private",
      Key: "k",
      ContentType: "image/jpeg",
    });

    expect(await store.get("k")).toEqual({
      bytes: new Uint8Array([9, 8, 7]),
      contentType: "image/png",
    });
    expect(await store.get("missing")).toBeNull();
    await expect(store.get("boom")).rejects.toThrow("down");

    sent.length = 0;
    await store.delete(Array.from({ length: 1500 }, (_, index) => `k${index}`));
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBeInstanceOf(DeleteObjectsCommand);
    expect((sent[0] as DeleteObjectsCommand).input.Delete?.Objects).toHaveLength(1000);
    expect((sent[1] as DeleteObjectsCommand).input.Delete?.Objects).toHaveLength(500);
  });

  it("从环境变量创建：缺任何一项都不创建", () => {
    const env = {
      S3_ENDPOINT: "http://x",
      S3_BUCKET: "b",
      S3_ACCESS_KEY_ID: "i",
      S3_SECRET_ACCESS_KEY: "s",
    };
    expect(createObjectStoreFromEnv(env)).toBeDefined();
    expect(createObjectStoreFromEnv({ ...env, S3_BUCKET: undefined })).toBeUndefined();
    expect(createObjectStoreFromEnv({})).toBeUndefined();
  });
});
