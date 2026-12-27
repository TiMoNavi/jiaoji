import { randomUUID } from "node:crypto";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createMeModule } from "./support/local/me";
import { createProfileApi } from "./support/local/profile";
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());
const origin = "https://profile.invalid";
function requests(app: ReturnType<typeof createApp>["app"], handle: string, owner: string) {
  const accountPicture = () =>
    app.request("/api/me/avatar", {
      method: "PUT",
      headers: { "X-Test-User": owner, Origin: origin },
      body: new Uint8Array([255, 216, 255, 224, 0, 16]),
    });
  const read = (version?: number, viewer?: string) =>
    app.request("/api/avatars/" + handle + (version !== undefined ? "?v=" + version : ""), {
      headers: viewer ? { "X-Test-User": viewer } : {},
    });
  const summary = async () => (await app.request("/api/profiles/" + handle)).json();
  return { accountPicture, read, summary };
}

function identityDuringRead(onRead: () => void): ReturnType<typeof createIdentityApi> {
  const identity = createIdentityApi(db);
  return {
    ...identity,
    async avatar(request) {
      const row = await identity.avatar(request);
      onRead();
      return row;
    },
  };
}

function profileReader(publication: Date, custom: () => boolean) {
  const publishedAt = async () => ({ at: publication, public_page: true, custom_avatar: custom() });
  return {
    ...createProfileApi(db),
    publishedAt,
    publishedSummary: async () => ({ ...(await publishedAt()), display_name: "陆杉", pub_no: 1 }),
  };
}
async function fixture(handle: string, changeOnRead = false) {
  const owner = randomUUID();
  await db.insert(users).values({ id: owner, displayName: "陆杉", handle });
  let instant = Date.parse("2027-05-02T11:00:00Z");
  let custom = false;
  const publication = new Date(instant + 100);
  const me = createMeModule(db, async (request) => request.headers.get("X-Test-User"), origin, {
    profiles: profileReader(publication, () => custom),
    identity: identityDuringRead(() => {
      if (changeOnRead) custom = true;
    }),
    contactKey: "test-contact-key-0123456789-0123456789",
    clock: () => new Date(instant),
  });
  const http = requests(createApp([me.register]).app, handle, owner);
  expect((await http.accountPicture()).status).toBe(200);
  return {
    owner,
    version: instant,
    ...http,
    publication,
    change: () => {
      instant += 200;
    },
    useCustom: () => {
      custom = true;
    },
  };
}
it("账户换图要重新发布，旧版本地址不能拿到新图", async () => {
  const { owner, read, version, accountPicture, summary, publication, change } =
    await fixture("lushan-old");
  expect((await read(version)).status).toBe(200);
  expect((await read(version + 1)).status).toBe(404);
  change();
  expect((await accountPicture()).status).toBe(200);
  expect((await read()).status).toBe(404);
  expect((await read(version)).status).toBe(404);
  expect((await read(undefined, owner)).status).toBe(200);
  expect(await summary()).toMatchObject({ has_avatar: false, avatar_version: null });
  publication.setTime(version + 300);
  expect((await read()).status).toBe(200);
  expect((await read(version)).status).toBe(404);
  expect((await read(version + 200)).status).toBe(200);
});
it("设置过独立头像后，即使隐藏或撤回也不向访客回退到账户头像", async () => {
  const { owner, read, version, summary, useCustom } = await fixture("lushan-new");
  expect((await read()).status).toBe(200);
  useCustom();
  expect((await read()).status).toBe(404);
  expect((await read(version)).status).toBe(404);
  expect((await read(undefined, owner)).status).toBe(200);
  expect(await summary()).toMatchObject({ has_avatar: false, avatar_version: null });
});

it("读取账户图片期间本人启用独立头像，正在读取的旧地址也停止返回账户图片", async () => {
  const { read } = await fixture("lushan-live", true);
  expect((await read()).status).toBe(404);
});
