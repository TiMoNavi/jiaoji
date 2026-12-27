import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  type FILE_INTERNAL,
  type InternalApi,
  type MATERIAL_INTERNAL,
  type PhotoPurpose,
  ProfileData,
  ProposeInput,
} from "@jiaoji/schema";
import { AppError, createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createProfileModule } from "../src/index";
import { unpublish, type ProfileService } from "../src/service";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const origin = "https://profile.invalid";
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function unexpected(): Promise<never> {
  throw new Error("不读取真实材料或对话");
}

type Source = { user_id: string; material_id: string; purpose: PhotoPurpose };
type Media = Pick<InternalApi<typeof FILE_INTERNAL>, "savePhoto" | "checkPhotos" | "readPhoto">;
function references() {
  const rows = new Map<string, Source>();
  const check = (user: string, id: string, purpose: PhotoPurpose) => {
    const row = rows.get(id);
    if (!row || row.user_id !== user || row.purpose !== purpose)
      throw new AppError("not_found", "找不到图片");
    return row;
  };
  const files: Media = {
    async savePhoto(input) {
      const id = randomUUID();
      rows.set(id, input);
      return { id };
    },
    async checkPhotos({ user_id, items }) {
      for (const { id, purpose } of items) check(user_id, id, purpose);
      return {};
    },
    async readPhoto({ user_id, id, purpose }) {
      return { material_id: check(user_id, id, purpose).material_id };
    },
  };
  return { files, rows };
}

const sample = Buffer.from("RIFF0000WEBP作品样例");
function materialsFor(owner: string) {
  const ready = new Set<string>();
  function addPhoto() {
    const id = randomUUID();
    ready.add(id);
    return id;
  }
  const group = addPhoto();
  const avatarImage = vi.fn<InternalApi<typeof MATERIAL_INTERNAL>["avatarImage"]>(
    async ({ user_id, id, purpose }) => {
      if (!purpose || user_id !== owner || !ready.has(id))
        throw new AppError("not_found", "未找到材料");
      return {
        approved_for: purpose,
        base64: sample.toString("base64"),
        content_type: "image/webp",
        face_count: id === group ? 2 : 1,
      };
    },
  );
  const materials = { texts: unexpected, digest: unexpected, avatarImage };
  return { materials, ready, group, addPhoto };
}

function fakePeople() {
  const owner = randomUUID(),
    peer = randomUUID(),
    event = randomUUID();
  const identity = {
    card: async (id: string) => ({
      id,
      displayName: "陆杉",
      handle: "lushan",
      status: "active" as const,
      avatarUpdatedAt: null,
    }),
    byHandle: async (handle: string) => (handle === "lushan" ? identity.card(owner) : null),
    defaultMatchConsent: async () => {},
  };
  const members = new Set<string>([owner, peer]);
  const signups = {
    sharedEvent: async ({ a, b }: { a: string; b: string }) => ({
      event_id: members.has(a) && members.has(b) ? event : null,
    }),
    activeMembers: async ({ event_id }: { event_id: string }) => ({
      ids: event_id === event ? [...members] : [],
    }),
  };
  const contacts = { connected: async () => ({ connected: false }) };
  const conversations = {
    find: unexpected,
    create: unexpected,
    unbindEvent: unexpected,
    eventId: unexpected,
    bindEvent: unexpected,
    userTexts: unexpected,
    latestUserAt: unexpected,
  };
  return { owner, peer, event, members, services: { identity, contacts, signups, conversations } };
}

function requests(app: ReturnType<typeof createApp>["app"], owner: string) {
  const read = (path: string, viewer?: string) =>
    app.request("/api" + path, { headers: viewer ? { "X-Test-User": viewer } : {} });
  const write = (body: unknown, viewer = owner, source = origin) =>
    app.request("/api/me/profile/photos", {
      method: "POST",
      headers: { Origin: source, "X-Test-User": viewer, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const remove = (id: string, viewer = owner) =>
    app.request("/api/me/profile/photos/" + id, {
      method: "DELETE",
      headers: { Origin: origin, "X-Test-User": viewer },
    });
  const draft = (id: string, viewer = owner) => read("/me/profile/media/" + id, viewer);
  const page = (id: string, viewer?: string, event?: string) =>
    read("/profiles/lushan/media/" + id + (event ? "?event_id=" + event : ""), viewer);
  const add = async (input: unknown) => {
    const response = await write(input);
    expect(response.status).toBe(200);
    const result = (await response.json()) as { fact_id: string; media_id: string };
    expect(result).toEqual({ fact_id: expect.any(String), media_id: expect.any(String) });
    return result;
  };
  return { read, write, remove, draft, page, add };
}

function fixture(missing?: "file" | "material") {
  const people = fakePeople();
  const { owner } = people;
  const storage = references();
  const photos = materialsFor(owner);
  const { register, service } = createProfileModule(
    db,
    async (request) => request.headers.get("X-Test-User"),
    origin,
    {
      ...people.services,
      files: missing === "file" ? undefined : storage.files,
      materials:
        missing === "material" ? { texts: unexpected, digest: unexpected } : photos.materials,
    },
  );
  const { app } = createApp([register]);
  return { ...people, ...storage, ...photos, service, ...requests(app, owner) };
}

type Fixture = ReturnType<typeof fixture>;
async function seed(service: ProfileService, owner: string, block = "cover") {
  const text = "完成了一张城市步行地图";
  const value =
    block === "cover"
      ? { headline: text }
      : block === "featured"
        ? { name: text, description: text }
        : { title: text };
  const ops = [{ op: "add", block, value, text, quote: text, origin: "said" }];
  const result = await service.propose(owner, ProposeInput.parse({ ops }), {
    actor: "ai",
    userTexts: async () => [text],
  });
  expect(result.rejected).toEqual([]);
  const id = result.applied[0]?.fact_id;
  if (!id) throw new Error("没有创建虚构事实");
  await service.confirm(owner, [id]);
  return id;
}
const publicPhoto = (ctx: Fixture, purpose: PhotoPurpose) => ({
  purpose,
  material_id: ctx.addPhoto(),
  audience: "public",
});
async function expectPhoto(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/webp");
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Location")).toBeNull();
  expect(Buffer.from(await response.arrayBuffer())).toEqual(sample);
}
it("独立头像绑定草稿和发布版本，隐藏与撤回立即拦住旧地址，放宽要再发布", async () => {
  const ctx = fixture();
  const { owner, peer, service, add, read, draft, page, remove } = ctx;
  await seed(service, owner);
  const photo = publicPhoto(ctx, "avatar");
  const { fact_id, media_id } = await add(photo);
  await expectPhoto(await draft(media_id));
  expect((await draft(media_id, peer)).status).toBe(404);
  expect((await read("/me/profile/media/" + media_id)).status).toBe(401);
  expect((await page(media_id)).status).toBe(404);
  await service.publish(owner, true);
  await expectPhoto(await page(media_id));
  const shown = (await (await read("/profiles/lushan/page")).json()) as { profile: unknown };
  const profile = ProfileData.parse(shown.profile);
  expect(profile.owner.avatar).toMatchObject({
    mediaId: media_id,
    src: "/api/profiles/lushan/media/" + media_id,
  });
  expect(JSON.stringify(profile)).not.toContain(photo.material_id);
  expect(profile.facts.some((fact) => fact.id === fact_id)).toBe(false);
  await service.userEdit(owner, fact_id, { audience: "owner" });
  expect((await page(media_id)).status).toBe(404);
  await service.userEdit(owner, fact_id, { audience: "public" });
  expect((await page(media_id)).status).toBe(404);
  await service.publish(owner, true);
  await expectPhoto(await page(media_id));
  expect((await remove(media_id)).status).toBe(204);
  expect((await page(media_id)).status).toBe(404);
  expect((await draft(media_id)).status).toBe(404);
});

it("换图前检查来源、审查和多人同意；错误请求与过期编辑都保留原有内容", async () => {
  const ctx = fixture();
  const { owner, peer, write, group, add, draft, remove, rows, materials } = ctx;
  const item = publicPhoto(ctx, "avatar");
  expect((await write(item, owner, "https://other.invalid")).status).toBe(403);
  expect((await write(item, peer)).status).toBe(404);
  for (const injection of [
    { src: "https://external.invalid" },
    { media_id: randomUUID() },
    { material_id: randomUUID() },
  ]) {
    expect((await write({ ...item, ...injection })).status).toBe(
      Object.hasOwn(injection, "material_id") ? 404 : 422,
    );
  }
  const choice = { ...item, material_id: group };
  expect((await write(choice)).status).toBe(422);
  expect(rows.size).toBe(0);
  const first = await add({ ...choice, others_confirmed: true });
  const next = { ...item, replace_id: first.media_id };
  materials.avatarImage.mockRejectedValueOnce(new AppError("conflict", "照片仍在审核中"));
  expect((await write(next)).status).toBe(409);
  await expectPhoto(await draft(first.media_id));
  expect((await remove(first.media_id, peer)).status).toBe(404);
  const second = await add(next);
  expect(second.fact_id).toBe(first.fact_id);
  expect((await write(next)).status).toBe(409);
  expect((await draft(first.media_id)).status).toBe(404);
  await expectPhoto(await draft(second.media_id));
});

it("照片墙按场次校验，移出和撤下立即拒绝，私密照片不能直接借用", async () => {
  const ctx = fixture();
  const { owner, peer, service, add, event, members, page, draft, remove } = ctx;
  await seed(service, owner);
  const item = await add({
    ...publicPhoto(ctx, "gallery"),
    audience: "event",
    caption: "徒步笔记",
  });
  const secret = await add({ purpose: "gallery", material_id: ctx.addPhoto() });
  await service.publish(owner, true);
  expect((await page(item.media_id)).status).toBe(404);
  expect((await page(secret.media_id, peer, event)).status).toBe(404);
  await expectPhoto(await draft(secret.media_id));
  await expectPhoto(await page(item.media_id, peer, event));
  members.delete(peer);
  expect((await page(item.media_id, peer, event)).status).toBe(404);
  const replacement = await add({
    ...publicPhoto(ctx, "gallery"),
    fact_id: item.fact_id,
    replace_id: item.media_id,
  });
  expect((await draft(item.media_id)).status).toBe(404);
  await service.publish(owner, true);
  await expectPhoto(await page(replacement.media_id));
  await unpublish(db, owner);
  expect((await page(replacement.media_id)).status).toBe(404);
  await expectPhoto(await draft(replacement.media_id));
  expect((await remove(replacement.media_id)).status).toBe(204);
  await expectPhoto(await draft(secret.media_id));
});

it.each(["projects", "featured", "experience"])(
  "%s 仅操作该事实自己的配图，换图和移图不改原文或其他事实",
  async (block) => {
    const ctx = fixture();
    const { owner, peer, service, write, add, remove, page, ready } = ctx;
    const cover = await seed(service, owner);
    const fact_id = await seed(service, owner, block);
    const purpose = block === "experience" ? "experience" : "project";
    const input = { purpose, fact_id, material_id: ctx.addPhoto() };
    const current = async () =>
      (await service.view(owner)).profile.facts.find((fact) => fact.id === fact_id);
    const original = await current();
    expect((await write({ ...input, fact_id: cover })).status).toBe(422);
    expect(
      (await write({ ...input, purpose: purpose === "project" ? "experience" : "project" })).status,
    ).toBe(422);
    expect((await write(input, peer)).status).toBe(404);
    const first = await add(input);
    expect(first.fact_id).toBe(fact_id);
    expect((await current())?.data.image).toMatchObject({ mediaId: first.media_id });
    await service.publish(owner, true);
    await expectPhoto(await page(first.media_id));
    const replacement = { ...input, material_id: ctx.addPhoto(), replace_id: first.media_id };
    const next = await add(replacement);
    expect((await page(first.media_id)).status).toBe(404);
    expect((await page(next.media_id)).status).toBe(404);
    await service.publish(owner, true);
    await expectPhoto(await page(next.media_id));
    ready.delete(replacement.material_id);
    expect((await page(next.media_id)).status).toBe(404);
    expect((await remove(next.media_id)).status).toBe(204);
    const result = await current();
    expect(result?.text).toEqual(original?.text);
    expect(result?.data).toEqual(original?.data);
  },
);

it.each(["file", "material"] as const)(
  "未接入 %s 时明确提示服务不可用，原有作品保留",
  async (missing) => {
    const ctx = fixture(missing);
    const fact_id = await seed(ctx.service, ctx.owner, "projects");
    const response = await ctx.write({ purpose: "project", fact_id, material_id: ctx.addPhoto() });
    expect(response.status).toBe(503);
    expect(ctx.rows.size).toBe(0);
    expect(
      (await ctx.service.view(ctx.owner)).profile.facts.find((item) => item.id === fact_id)?.data,
    ).not.toHaveProperty("image");
  },
);

it("旧材料服务没有分用途审核回执时，不允许保存或读取为主页照片", async () => {
  const ctx = fixture();
  const input = publicPhoto(ctx, "gallery");
  const legacy = {
    base64: sample.toString("base64"),
    content_type: "image/webp" as const,
    face_count: 1,
  };
  ctx.materials.avatarImage.mockResolvedValueOnce(legacy);
  expect((await ctx.write(input)).status).toBe(409);
  expect(ctx.rows.size).toBe(0);
  const { media_id } = await ctx.add(input);
  ctx.materials.avatarImage.mockResolvedValueOnce(legacy);
  expect((await ctx.draft(media_id)).status).toBe(404);
});

it("从材料库取图期间主人收紧授权，不把已经读到的字节交给访客", async () => {
  const ctx = fixture();
  await seed(ctx.service, ctx.owner);
  const { fact_id, media_id } = await ctx.add(publicPhoto(ctx, "gallery"));
  await ctx.service.publish(ctx.owner, true);
  ctx.materials.avatarImage.mockImplementationOnce(async () => {
    await ctx.service.userEdit(ctx.owner, fact_id, { audience: "owner" });
    return {
      base64: sample.toString("base64"),
      approved_for: "gallery",
      content_type: "image/webp",
      face_count: 1,
    };
  });
  expect((await ctx.page(media_id)).status).toBe(404);
  await expectPhoto(await ctx.draft(media_id));
});

it("另一端在取图期间先换好头像，迟到的保存不得覆盖新头像", async () => {
  const ctx = fixture();
  const first = await ctx.add(publicPhoto(ctx, "avatar"));
  const change = () => ({ ...publicPhoto(ctx, "avatar"), replace_id: first.media_id });
  let winner = "";
  ctx.materials.avatarImage.mockImplementationOnce(async () => {
    winner = (await ctx.add(change())).media_id;
    return {
      base64: sample.toString("base64"),
      approved_for: "avatar",
      content_type: "image/webp",
      face_count: 1,
    };
  });
  expect((await ctx.write(change())).status).toBe(409);
  await expectPhoto(await ctx.draft(winner));
  expect((await ctx.draft(first.media_id)).status).toBe(404);
});
