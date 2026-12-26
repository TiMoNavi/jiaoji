import { randomUUID } from "node:crypto";
import { conversations } from "@jiaoji/agent/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { IDENTITY_INTERNAL, type InternalApi, type MATERIAL_INTERNAL } from "@jiaoji/schema";
import { AppError, createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createIdentityApi } from "./support/local/identity";
import { createInterviewAvatar, createMeModule } from "./support/local/me";
import { publishProfile } from "./support/local/publication";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const origin = "https://avatar.invalid";
const sample = Buffer.from("RIFF0000WEBP虚构头像");
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

type ReadPhoto = InternalApi<typeof MATERIAL_INTERNAL>["avatarImage"];

function approvedAvatar(owner: string, id: string) {
  const image = {
    content_type: "image/webp" as const,
    base64: sample.toString("base64"),
    approved_for: "avatar" as const,
    face_count: 1,
  };
  const avatarImage = vi.fn<ReadPhoto>(async (request) => {
    if (request.user_id !== owner || request.id !== id || request.purpose !== "avatar")
      throw new AppError("not_found", "未找到照片");
    return image;
  });
  const read = async (user_id: string, id: string, purpose?: "avatar") => {
    const current = await avatarImage({ user_id, id, purpose });
    return {
      bytes: Buffer.from(current.base64, "base64"),
      contentType: current.content_type,
      filename: null,
      description: undefined,
      face_count: current.face_count,
      approved_for: current.approved_for,
    };
  };
  return { avatarImage, image, read };
}

function requests(app: ReturnType<typeof createApp>["app"], user: string, handle: string) {
  const get = (viewer?: string) =>
    app.request("/api/avatars/" + handle, {
      headers: viewer ? { "X-Test-User": viewer } : {},
    });
  const save = async (material_id: string, conversation_id: string) =>
    app.request("/api/me/avatar/material", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": user },
      body: JSON.stringify({ material_id, conversation_id }),
    });
  const change = () =>
    app.request("/api/me/avatar", {
      method: "PUT",
      headers: { Origin: origin, "X-Test-User": user },
      body: new Uint8Array([255, 216, 255, 224, 0, 16]),
    });
  return { get, save, change };
}

async function fixture(handle: string, withReader = true) {
  const owner = randomUUID(),
    id = randomUUID(),
    chat = randomUUID();
  await db.insert(users).values({ id: owner, displayName: "陆杉", handle });
  await db.insert(conversations).values({ id: chat, userId: owner, module: "profile" });
  const auth = async (request: Request) => request.headers.get("X-Test-User");
  const { avatarImage, image, read } = approvedAvatar(owner, id);
  const identity = createIdentityApi(db);
  const me = createMeModule(db, auth, origin, {
    identity,
    materials: withReader ? { avatarImage } : undefined,
    contactKey: "test-contact-key-0123456789-0123456789",
    clock: () => new Date(1),
  });
  const interview = createInterviewAvatar(db, auth, origin, read, me.setAvatar);
  const { app } = createApp([me.register, interview.register]);
  const http = requests(app, owner, handle);
  expect((await http.save(id, chat)).status).toBe(200);
  await publishProfile(db, owner, true);
  const record = async () =>
    IDENTITY_INTERNAL.avatar.output.parse(await identity.avatar({ user_id: owner })).avatar;
  return { ...http, avatarImage, image, record, owner, id };
}

it("访谈保存材料编号，账户头像也要重新按本人、用途和审核结果取图", async () => {
  const { get, record, owner, id, avatarImage, image } = await fixture("lushan-source");
  const saved = await record();
  expect(saved).toMatchObject({ material_id: id });
  expect(IDENTITY_INTERNAL.saveAvatar.input.parse({ user_id: owner, ...saved })).toMatchObject({
    material_id: id,
  });
  expect(Buffer.from(await (await get()).arrayBuffer())).toEqual(sample);
  expect(avatarImage).toHaveBeenLastCalledWith({ user_id: owner, id, purpose: "avatar" });
  avatarImage.mockResolvedValueOnce({ ...image, approved_for: undefined });
  expect((await get()).status).toBe(404);
  avatarImage.mockResolvedValueOnce({
    ...image,
    base64: Buffer.from("RIFF0000WEBP变更").toString("base64"),
  });
  expect((await get()).status).toBe(404);
  avatarImage.mockRejectedValue(new AppError("not_found", "照片已撤回"));
  expect((await get()).status).toBe(404);
  expect((await get(owner)).status).toBe(404);
});

it("访谈材料失效不影响后来直接上传的账户头像，换图清掉旧来源", async () => {
  const { get, record, owner, id, avatarImage, change } = await fixture("lushan-account");
  expect(await record()).toMatchObject({ material_id: id });
  avatarImage.mockRejectedValue(new AppError("forbidden", "审核未通过"));
  expect((await get()).status).toBe(404);
  expect((await change()).status).toBe(200);
  expect((await record())?.material_id).toBeUndefined();
  avatarImage.mockClear();
  expect((await get(owner)).status).toBe(200);
  expect(avatarImage).not.toHaveBeenCalled();
});

it("旧读端未接材料服务时不用账户里的副本兜底，服务恢复后再重试", async () => {
  const { get } = await fixture("lushan-offline", false);
  expect((await get()).status).toBe(503);
});
