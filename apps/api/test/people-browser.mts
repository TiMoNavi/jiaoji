/** 本地双用户浏览器回归。使用独立 PGlite、真实画像和联系人路由，替代登录和模型。 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { users } from "@jiaoji/identity/db";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { conversations, messages } from "@jiaoji/agent/db";
import { contactChannels, contactGrants } from "@jiaoji/contact/db";
import { publications } from "@jiaoji/profile/db";
import { type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { UiDirective, EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { createProfileModule } from "./support/local/profile";
import { createContactModule } from "./support/local/contacts";
import { createMeModule } from "./support/local/me";
import { createSealer } from "@jiaoji/contact/seal";
import { createMatchModule, createMatchService, MemorySessions } from "@jiaoji/match";
import { createDbMatchData } from "./support/local/match-data";
import { fakeChat } from "./support/fake-match-chat";

const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const out = "artifacts/e2e/2026-12-20-v2";
mkdirSync(out, { recursive: true });
const testDb = await createTestDb();
const db = testDb.db as unknown as Db;
const authenticate = async (r: Request) => r.headers.get("X-Test-User");
const profile = createProfileModule(db, authenticate, base);
const key = "test-contact-key-0123456789-0123456789";
const sealer = createSealer(key);
const eventId = randomUUID();
const match = createMatchService({
  data: createDbMatchData(db),
  sessions: new MemorySessions(),
  chat: fakeChat().chat,
  resolveEvent: async () => eventId,
});
const { app } = createApp([
  profile.register,
  createMeModule(db, authenticate, base, { contactKey: key }).register,
  createContactModule(db, authenticate, base, key),
  createMatchModule(match, authenticate),
]);
const accounts = [
  ["Berry", "berry", "产品经理", "我喜欢做用户访谈，也喜欢把访谈里听到的点子做成能上手试的原型。"],
  [
    "林夏",
    "linxia",
    "空间计算工程师",
    "我用 Unity 做空间交互，最近在试着把房间里的桌椅变成游戏里的道具。",
  ],
  [
    "周衍",
    "zhouyan",
    "计算机视觉工程师",
    "我关注视觉算法和产品体验，喜欢把抽象问题做成真正可用的工具。",
  ],
  [
    "何晴",
    "heqing",
    "交互设计师",
    "喜欢把模糊的想法做成交互原型，正在研究手势和声音怎么配合更自然。",
  ],
].map(([name, handle, role, bio]) => ({
  id: randomUUID(),
  name: name!,
  handle: handle!,
  role: role!,
  bio: bio!,
}));
const me = accounts[0]!,
  target = accounts[2]!;
const browser = await chromium.launch();
try {
  for (const a of accounts) {
    await db
      .insert(users)
      .values({ id: a.id, displayName: a.name, handle: a.handle, ageBand: "adult" });
    await db.insert(contactChannels).values({
      userId: a.id,
      kind: "wechat_id",
      label: "工作微信",
      valueCiphertext: sealer.seal(a.handle + "_demo"),
      audience: "connected",
    });
    const conversationId = randomUUID();
    await db.insert(conversations).values({ id: conversationId, userId: a.id, module: "profile" });
    const offer = "可以一起梳理产品原型的验证方案";
    const input = [
      ["cover", a.role, { headline: a.role }],
      ["about", a.bio, { kind: "bio", text: a.bio }],
      ["offers", offer, { title: "一起做原型", description: offer }],
    ] as const;
    for (const [j, [, content]] of input.entries())
      await db.insert(messages).values({
        conversationId,
        seq: j + 1,
        content,
        role: "user",
        createdAt: new Date(Date.now() + 100 * j),
      });
    const result = (await profile.tools
      .find((t) => t.definition.name === "profile_propose")!
      .run(
        { userId: a.id, conversationId, turn: 1 },
        {
          ops: input.map(([block, text, value]) => ({
            op: "add",
            origin: "said",
            block,
            text,
            quote: text,
            value,
            audience: "public",
          })),
        },
        { emitUi: async () => randomUUID() },
      )) as { rejected: unknown[]; applied: { fact_id: string }[] };
    assert.deepEqual(result.rejected, []);
    await profile.service.confirm(
      a.id,
      result.applied.map((x) => x.fact_id),
    );
    await profile.service.publish(a.id);
  }
  const before = await profile.service.published(target.id);
  assert.equal((await db.select().from(publications)).filter((p) => p.pageData).length, 4);
  await db
    .insert(events)
    .values({ id: eventId, createdBy: me.id, info: { ...EMPTY_EVENT_INFO, title: "周末创客松" } });
  await db
    .insert(eventMembers)
    .values(accounts.map((a) => ({ eventId, userId: a.id, state: "active" as const })));
  assert.deepEqual(await profile.service.published(target.id), before);
  console.info("PASS 4 published pages, target page unchanged after joining event");
  const message = "你好，我正在做一个 MR 原型，想聊聊视觉算法。";
  for (const a of [me, target]) {
    const page = await browser.newPage({ viewport: { width: a === me ? 1440 : 390, height: 900 } });
    page.setDefaultTimeout(9000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/**", async (route) => {
      const r = route.request(),
        u = new URL(r.url());
      const path = u.pathname;
      if (path === "/api/account/me")
        return route.fulfill({
          json: {
            id: a.id,
            display_name: a.name,
            handle: a.handle,
            age_band: "adult",
            status: "active",
          },
        });
      if (path === "/api/events")
        return route.fulfill({
          json: {
            organized: [],
            joined: [
              {
                id: eventId,
                code: "DEMO",
                state: "active",
                status: "published",
                role: "member",
                starts_at: "2030-08-15T10:00:00Z",
                title: "周末创客松",
              },
            ],
          },
        });
      if (path === "/api/invites/DEMO/people")
        return route.fulfill({ json: { visible: false, total: 4, items: [] } });
      if (path.endsWith("/turns")) {
        const people = await match.cards(
          { userId: a.id, conversationId: path.split("/")[3]! },
          accounts.slice(1).map((x) => x.id),
        );
        const directive = UiDirective.parse({
          directive_id: randomUUID(),
          tool: "ui.show_people",
          args: { people },
        });
        const reply = {
          message_id: randomUUID(),
          delta: "这三位都愿意一起做原型，看看谁的方向和你最合拍？",
        };
        return route.fulfill({
          contentType: "text/event-stream",
          body:
            "event: message.delta\ndata: " +
            JSON.stringify(reply) +
            "\n\nevent: ui.directive\ndata: " +
            JSON.stringify(directive) +
            "\n\n",
        });
      }
      const response = await app.request(r.url(), {
        method: r.method(),
        headers: { "X-Test-User": a.id, Origin: base, "Content-Type": "application/json" },
        ...(r.postData() ? { body: r.postData()! } : {}),
      });
      if (!response.ok) console.info(response.status, path, await response.clone().text());
      return route.fulfill({
        status: response.status,
        contentType: response.headers.get("content-type") ?? "application/json",
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    const snap = async (name: string) => {
      await page.waitForTimeout(500);
      await page.locator(".paper-drawer[open]").evaluateAll(async (drawers) => {
        await Promise.all(
          drawers.flatMap((el) =>
            el.getAnimations().map((a: { finished: Promise<unknown> }) => a.finished),
          ),
        );
      });
      await page.screenshot({ path: out + "/db-" + name + ".png" });
    };
    try {
      if (a === me) {
        await page.goto(base + "/find");
        await page.waitForFunction(
          (id) => !!localStorage.getItem("jiaoji-agent:people:" + id),
          me.id,
        );
        const composer = page
          .locator(".tp-composer textarea:not([readonly]), .tp-composer [contenteditable=true]")
          .first();
        await composer.fill("我想做一款 MR 游戏，帮我找几个能一起做原型的队友。");
        await composer.press("Enter");
        await page.locator(".pp-track").getByText(target.bio).waitFor();
        await page.waitForTimeout(1200);
        await snap("find");
        await page.getByRole("button", { name: "看第 2 位 周衍的详情" }).click();
        await page.locator(".paper-drawer #about").getByText(target.bio).first().waitFor();
        assert.equal(
          await page
            .locator(".paper-drawer .profile-paper .default-avatar img")
            .getAttribute("src"),
          "/avatars/default-rect.png",
        );
        assert.equal(
          await page.locator(".paper-drawer .profile-paper [aria-label='快捷入口']").count(),
          0,
        );
        await page
          .locator(".paper-drawer")
          .getByText(/可以一起梳理产品原型/)
          .first()
          .waitFor({ state: "attached" });
        await snap("detail");
        await page.getByRole("dialog").getByText("想认识 TA").click();
        await page.locator(".pp-preview").getByText(me.bio).waitFor();
        await page.locator(".pp-preview").getByText(target.bio).waitFor();
        await page.locator(".pp-draft").fill(message);
        await snap("intro");
        await page.getByText("检查留言并继续").click();
        assert.equal((await db.select().from(contactGrants)).length, 0);
        await page.getByText("确认发送", { exact: true }).click();
        await page.getByText(/介绍请求已发送/).waitFor();
        const [grant] = await db.select().from(contactGrants);
        assert.equal(grant?.message, message);
        assert.equal(grant?.targetId, target.id);
        assert.equal(grant?.status, "pending");
        console.info(
          "PASS /find SSE → persisted bio → full detail → both profiles → review → one pending request for 周衍",
        );
      } else {
        await page.goto(base + "/inbox");
        await page.getByText(message).waitFor();
        assert.equal(await page.getByText("berry_demo").count(), 0);
        await snap("inbox");
        await page.getByRole("button", { name: /查看画像/ }).click();
        await page.locator(".paper-drawer #about").getByText(me.bio).first().waitFor();
        assert.equal(
          await page
            .locator(".paper-drawer .profile-paper .default-avatar img")
            .getAttribute("src"),
          "/avatars/default-rect.png",
        );
        await snap("inbox-profile");
        await page.getByRole("button", { name: "关闭画像" }).click();
        await page.getByRole("button", { name: /同意并交换联系方式/ }).click();
        await page.getByText("berry_demo").waitFor();
        await snap("accepted");
        assert.equal((await db.select().from(contactGrants))[0]?.status, "accepted");
        console.info(
          "PASS second user received exact message → sender profile → accepted → permitted channel",
        );
      }
      assert.deepEqual(errors, []);
    } catch (e) {
      console.info(errors, await page.locator("body").innerText());
      throw e;
    }
    await page.close();
  }
} finally {
  await browser.close();
  await testDb.pg.close();
}
