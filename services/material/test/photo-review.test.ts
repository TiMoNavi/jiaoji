import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { materials, media } from "../src/db";
import { sha256, type MaterialStorage } from "../src/files";
import type { DescribePhoto } from "../src/parser";
import { createMaterialService } from "../src/service";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());
afterEach(() => vi.restoreAllMocks());

const processed = Buffer.from("RIFF0000WEBP虚构街区");
const description = {
  alt: "街区图",
  caption: "街区步行",
  focus: "50% 50%",
  suggested_blocks: ["gallery"],
};
function pendingTask() {
  let done!: () => void;
  const pending = new Promise<void>((resolve) => {
    done = resolve;
  });
  return { pending, done };
}
async function seedPendingPhoto() {
  const userId = randomUUID(),
    id = randomUUID();
  const key = "media/" + id + "/" + sha256(processed).toString("hex") + "/0.webp";
  await db.insert(materials).values({ id, userId, kind: "photo", status: "ready" });
  await db.insert(media).values({
    materialId: id,
    moderation: "pending",
    variants: { variants: [{ width: 320, key }], keys: [key] },
  });
  return { id, userId };
}

async function photo() {
  const { id, userId } = await seedPendingPhoto();
  const owner = { userId };
  const read = vi.fn<MaterialStorage["read"]>(async () => processed);
  const reviewPhoto = vi.fn<DescribePhoto>(async () => ({ ...description, moderation: "pass" }));
  const current = async () => {
    const [image] = await db.select().from(media).where(eq(media.materialId, id));
    return image?.moderation;
  };
  const account = {
    id: userId,
    handle: "walk",
    displayName: "秋林",
    status: "active",
    avatarUpdatedAt: null,
  };
  const service = () =>
    createMaterialService({
      db,
      reviewPhoto,
      identity: { cards: async () => ({ cards: [account] }) },
      enqueue: vi.fn(),
      storage: { signUpload: vi.fn(), read, write: vi.fn(), head: vi.fn(), delete: vi.fn() },
    });
  const one = service(),
    two = service();
  return {
    current,
    read,
    reviewPhoto,
    account,
    first: () => one.reviewPhoto(owner, id),
    second: () => two.reviewPhoto(owner, id),
    withdraw: () => two.withdraw(owner, id),
  };
}

function holdReview(item: Awaited<ReturnType<typeof photo>>) {
  const entered = pendingTask(),
    finish = pendingTask();
  item.reviewPhoto.mockImplementationOnce(async () => {
    entered.done();
    await finish.pending;
    return { ...description, moderation: "pass" };
  });
  return { waiting: entered.pending, finish: finish.done };
}

it("两实例同时复核同一张图只提交一次，已决后直接使用原结论", async () => {
  const item = await photo(),
    hold = holdReview(item);
  const first = item.first();
  await hold.waiting;
  await expect(item.second()).rejects.toMatchObject({ code: "conflict" });
  expect(await item.current()).toBe("pending");
  hold.finish();
  await expect(first).resolves.toEqual({ moderation: "pass" });
  await expect(item.second()).resolves.toEqual({ moderation: "pass" });
  expect(item.reviewPhoto).toHaveBeenCalledTimes(1);
});

it("审核进行中撤回资料，不写入迟来的通过结论", async () => {
  const item = await photo(),
    hold = holdReview(item);
  const first = item.first();
  await hold.waiting;
  await item.withdraw();
  hold.finish();
  await expect(first).rejects.toMatchObject({ code: "not_found" });
  expect(await item.current()).toBe("pending");
  await expect(item.second()).rejects.toMatchObject({ code: "not_found" });
});

it("读取图片期间已撤回，不再把数据交给审核器", async () => {
  const item = await photo();
  item.read.mockImplementationOnce(async () => {
    await item.withdraw();
    return processed;
  });
  await expect(item.first()).rejects.toMatchObject({ code: "not_found" });
  expect(item.reviewPhoto).not.toHaveBeenCalled();
});

it("读图期间账号开始注销，不能再送审或放行", async () => {
  const item = await photo();
  item.read.mockImplementationOnce(async () => {
    item.account.status = "deleting";
    return processed;
  });
  await expect(item.first()).rejects.toMatchObject({ code: "not_found" });
  expect(item.reviewPhoto).not.toHaveBeenCalled();
  expect(await item.current()).toBe("pending");
});

it("第一次审核超时后允许原图重试，过期结论不能覆盖新的拒绝", async () => {
  const item = await photo(),
    hold = holdReview(item);
  const first = item.first();
  await hold.waiting;
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 100_000);
  item.reviewPhoto.mockResolvedValueOnce({ ...description, moderation: "reject" });
  await expect(item.second()).resolves.toEqual({ moderation: "reject" });
  hold.finish();
  await expect(first).rejects.toMatchObject({ code: "conflict" });
  expect(await item.current()).toBe("reject");
});

it("原处理图内容变化时不发审，恢复原件后可以重试", async () => {
  const item = await photo();
  item.read.mockResolvedValueOnce(Buffer.from("RIFF0000WEBP非原图"));
  await expect(item.first()).rejects.toMatchObject({ code: "conflict" });
  expect(item.reviewPhoto).not.toHaveBeenCalled();
  await expect(item.second()).resolves.toEqual({ moderation: "pass" });
});

it("审核中开始注销，迟来的通过仍不能写入", async () => {
  const item = await photo(),
    hold = holdReview(item);
  const first = item.first();
  await hold.waiting;
  item.account.status = "deleting";
  hold.finish();
  await expect(first).rejects.toMatchObject({ code: "not_found" });
  expect(await item.current()).toBe("pending");
});

it("过期结果即使还没有人重试也不能生效，释放后允许重新审核", async () => {
  const item = await photo(),
    hold = holdReview(item);
  const first = item.first();
  await hold.waiting;
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 100_000);
  hold.finish();
  await expect(first).rejects.toMatchObject({ code: "unavailable" });
  expect(await item.current()).toBe("pending");
  await expect(item.second()).resolves.toEqual({ moderation: "pass" });
});
