/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应和工具返回，不逐个声明类型 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { publications } from "@jiaoji/profile/db";
import { conversations, messages } from "@jiaoji/agent/db";
import { materialChunks, materials } from "@jiaoji/material/db";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { ProposeOp } from "@jiaoji/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { createProfileModule } from "./support/local/profile";

const origin = "https://jiaoji.test";

type Emitted = Array<{ tool: string; args: any }>;

describe("画像服务：对话 → 草稿 → 本人确认 → 发布", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let profile: ReturnType<typeof createProfileModule>;
  let app: ReturnType<typeof createApp>["app"];

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    profile = createProfileModule(
      db,
      async (request) => request.headers.get("X-Test-User"),
      origin,
    );
    app = createApp([profile.register]).app;
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  const tool = (name: string) => profile.tools.find((entry) => entry.definition.name === name)!;

  /** 一场画像对话：本人说了这些话 */
  async function chat(said: string[]) {
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: "小林",
      handle: `u${userId.slice(0, 8)}`,
    });
    const conversationId = randomUUID();
    await db.insert(conversations).values({ id: conversationId, userId, module: "profile" });
    let seq = 0;
    const say = async (content: string) => {
      await db.insert(messages).values({
        conversationId,
        seq: ++seq,
        role: "user",
        content,
        createdAt: new Date(Date.now() + seq * 1000),
      });
    };
    for (const line of said) await say(line);
    const emitted: Emitted = [];
    const ctx = {
      emitUi: async (directive: any) => {
        emitted.push({ tool: directive.tool, args: directive.args });
        return randomUUID();
      },
    };
    const owner = { userId, conversationId, turn: 1 };
    const call = async (name: string, input: unknown) =>
      (await tool(name).run(owner, input, ctx)) as any;
    return { userId, conversationId, owner, emitted, call, say, handle: `u${userId.slice(0, 8)}` };
  }

  const add = (
    op: Partial<ProposeOp> & { block: string; value: unknown; text: string },
  ): ProposeOp => ({ op: "add", origin: "said", ...op }) as ProposeOp;

  const post = (userId: string, path: string, payload: unknown, method = "POST") =>
    app.request(`${origin}/api${path}`, {
      method,
      headers: { "X-Test-User": userId, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  const get = (userId: string | null, path: string) =>
    app.request(`${origin}/api${path}`, { headers: userId ? { "X-Test-User": userId } : {} });

  it("本人原话撑着的内容直接生效，并推进阶段", async () => {
    const t = await chat(["我是做独立游戏的，现在在做一款像素风的解谜游戏"]);
    const result = await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "做像素风解谜游戏的独立开发者" },
          text: "做像素风解谜游戏的独立开发者",
          quote: "我是做独立游戏的",
        }),
      ],
    });
    expect(result.rejected).toEqual([]);
    expect(result.applied[0].needs_confirm).toBeUndefined();
    expect(result.draft_version).toBeGreaterThan(0);
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.stage).toBe("opening");
    expect(view.profile.facts).toHaveLength(1);
    expect(view.profile.facts[0].status).toBe("confirmed");
  });

  it("quote 不是本人说过的话 → 按推断处理，等本人确认，也不计入清单", async () => {
    const t = await chat(["我做游戏"]);
    const result = await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "获奖无数的游戏设计师" },
          text: "获奖无数的游戏设计师",
          quote: "我拿过很多奖",
        }),
      ],
    });
    expect(result.applied[0].needs_confirm).toBe(true);
    expect(result.applied[0].note).toContain("找不到原文");
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.pending).toHaveLength(1);
    expect(view.checklist.entries.find((e: any) => e.key === "headline").done).toBe(false);
  });

  it("“能给”要本人点选或确认才生效；模型自己不能确认", async () => {
    const t = await chat(["我能帮人做游戏的音效"]);
    const result = await t.call("profile_propose", {
      ops: [
        add({
          block: "offers",
          value: { title: "游戏音效设计" },
          text: "游戏音效设计",
          quote: "我能帮人做游戏的音效",
        }),
      ],
    });
    const id = result.applied[0].fact_id;
    expect(result.applied[0].needs_confirm).toBe(true);
    const confirm = await t.call("profile_propose", { ops: [{ op: "confirm", fact: id }] });
    expect(confirm.rejected[0].code).toBe("forbidden");
    // 发确认卡、本人回话之后，才能确认
    await t.call("ui_confirm_facts", { facts: [id] });
    await t.say("对，就是这样");
    const ok = await t.call("profile_propose", { ops: [{ op: "confirm", fact: id }] });
    expect(ok.rejected).toEqual([]);
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.pending).toHaveLength(0);
  });

  it("本人在界面上点“对”直接确认，点“不要”撤回", async () => {
    const t = await chat(["我能帮人做游戏的音效", "我也会写剧本"]);
    const r = await t.call("profile_propose", {
      ops: [
        add({
          block: "offers",
          value: { title: "游戏音效设计" },
          text: "游戏音效设计",
          quote: "我能帮人做游戏的音效",
        }),
        add({
          block: "offers",
          value: { title: "剧本写作" },
          text: "剧本写作",
          quote: "我也会写剧本",
        }),
      ],
    });
    const [a, b] = r.applied.map((x: any) => x.fact_id);
    expect((await post(t.userId, "/me/profile/facts/confirm", { facts: [a] })).status).toBe(200);
    const after = (await (
      await post(t.userId, "/me/profile/facts/reject", { facts: [b] })
    ).json()) as any;
    expect(after.profile.facts.map((f: any) => f.id)).toEqual([a]);
    expect(after.profile.facts[0].status).toBe("confirmed");
  });

  it("选项卡：本人点选的写进页面，模型不能在他没回话时替他选", async () => {
    const t = await chat([]);
    const writes = { block: "interests", value: { title: "像素画" }, text: "像素画" };
    await t.call("ui_ask", {
      questions: [
        {
          question: "平时更爱做什么？",
          multi: false,
          options: [
            { label: "像素画", writes },
            {
              label: "写代码",
              writes: { block: "interests", value: { title: "写代码" }, text: "写代码" },
            },
          ],
        },
      ],
    });
    const card = t.emitted.find((e) => e.tool === "ui.ask")!.args.card_id;
    const early = await t.call("profile_propose", {
      ops: [{ op: "pick", card, choices: ["像素画"] }],
    });
    expect(early.rejected[0].code).toBe("forbidden");
    const res = await post(t.userId, `/me/profile/cards/${card}/pick`, { choices: ["像素画"] });
    expect(res.status).toBe(200);
    const view = (await res.json()) as any;
    expect(view.profile.facts.map((f: any) => f.text)).toEqual(["像素画"]);
    expect(view.profile.facts[0].status).toBe("confirmed");
    // 再点一次不会重复写
    const again = (await (
      await post(t.userId, `/me/profile/cards/${card}/pick`, { choices: ["像素画"] })
    ).json()) as any;
    expect(again.profile.facts).toHaveLength(1);
  });

  it("选项卡写的是只能有一条的积木（封面）而已经有了：换成点选的这一条，不报错", async () => {
    const t = await chat(["我做游戏"]);
    await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "做游戏的人" },
          text: "做游戏的人",
          quote: "我做游戏",
        }),
      ],
    });
    await t.call("ui_ask", {
      questions: [
        {
          question: "哪句更像你？",
          multi: false,
          options: [
            {
              label: "B",
              writes: {
                block: "cover",
                value: { headline: "做像素风解谜的人" },
                text: "做像素风解谜的人",
              },
            },
            { label: "C" },
          ],
        },
      ],
    });
    const card = t.emitted.find((e) => e.tool === "ui.ask")!.args.card_id;
    const view = (await (
      await post(t.userId, `/me/profile/cards/${card}/pick`, { choices: ["B"] })
    ).json()) as any;
    const covers = view.profile.facts.filter((f: any) => f.block === "cover");
    expect(covers).toHaveLength(1);
    expect(covers[0].data.headline).toBe("做像素风解谜的人");
  });

  it("writes 写不进页面的选项卡不会发出去", async () => {
    const t = await chat([]);
    const r = await t.call("ui_ask", {
      questions: [
        {
          question: "？",
          multi: false,
          options: [
            { label: "A", writes: { block: "cover", value: { nope: 1 }, text: "x" } },
            { label: "B" },
          ],
        },
      ],
    });
    expect(r.ok).toBe(false);
    expect(t.emitted).toHaveLength(0);
  });

  it("本人手动改过的内容，模型不能改回去", async () => {
    const t = await chat(["我做游戏"]);
    const r = await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "做游戏的人" },
          text: "做游戏的人",
          quote: "我做游戏",
        }),
      ],
    });
    const id = r.applied[0].fact_id;
    const edit = await post(
      t.userId,
      `/me/profile/facts/${id}`,
      { data: { headline: "独立游戏开发者" }, text: "独立游戏开发者" },
      "PATCH",
    );
    expect(edit.status).toBe(200);
    const again = await t.call("profile_propose", {
      ops: [{ op: "set", fact: id, value: { headline: "改回去" } }],
    });
    expect(again.rejected[0].code).toBe("user_locked");
  });

  it("模型自己收紧可见范围会被忽略；本人说了并带原话才收紧", async () => {
    const t = await chat(["我做游戏", "这条只给我自己看"]);
    const r = await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "做游戏的人" },
          text: "做游戏的人",
          quote: "我做游戏",
          audience: "event",
        }),
        add({
          block: "interests",
          value: { title: "像素画" },
          text: "像素画",
          quote: "这条只给我自己看",
          audience: "owner",
        }),
      ],
    });
    expect(r.notes.join("")).toContain("可见范围按默认");
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.profile.facts.find((f: any) => f.block === "cover").audience).toBe("public");
    expect(view.profile.facts.find((f: any) => f.block === "interests").audience).toBe("owner");
  });

  it("只有标题的事实会被指出来，让模型补完", async () => {
    const t = await chat(["我做游戏", "有空接外包做关卡"]);
    const thin = await t.call("profile_propose", {
      ops: [
        add({
          block: "offers",
          value: { title: "关卡设计外包" },
          text: "有空接外包做关卡",
          quote: "有空接外包做关卡",
        }),
      ],
    });
    expect(thin.thin.join("")).toContain("description");
    const full = await t.call("profile_propose", {
      ops: [
        add({
          block: "offers",
          value: { title: "关卡设计", description: "小体量独立游戏的关卡和节奏，可以帮忙过一遍" },
          text: "有空接外包做关卡",
          quote: "有空接外包做关卡",
        }),
      ],
    });
    expect(full.thin).toEqual([]);
  });

  it("同名的项目不能 add 两次，补充要用 set 改原来那条", async () => {
    const t = await chat(["我做游戏", "有个像素塔防"]);
    const first = await t.call("profile_propose", {
      ops: [
        add({
          block: "projects",
          value: { title: "像素塔防" },
          text: "像素塔防",
          quote: "有个像素塔防",
        }),
      ],
    });
    expect(first.rejected).toEqual([]);
    const again = await t.call("profile_propose", {
      ops: [
        add({
          block: "projects",
          value: { title: "像素塔防" },
          text: "像素塔防，一个人做的",
          quote: "有个像素塔防",
        }),
      ],
    });
    expect(again.rejected[0].code).toBe("conflict");
    expect(again.rejected[0].message).toContain("set");
  });

  it("text 写成“补充…”这样的修改说明会被换成事实本身", async () => {
    const t = await chat(["我做游戏", "有个像素塔防"]);
    const added = await t.call("profile_propose", {
      ops: [
        add({
          block: "projects",
          value: { title: "像素塔防" },
          text: "像素塔防",
          quote: "有个像素塔防",
        }),
      ],
    });
    const id = added.applied[0].fact_id;
    const r = await t.call("profile_propose", {
      ops: [
        {
          op: "set",
          fact: id,
          value: { title: "像素塔防", description: "一个人做的小体量塔防，已上架" },
          text: "补充项目描述",
          origin: "said",
          quote: "有个像素塔防",
        } as ProposeOp,
      ],
    });
    expect(r.notes.join("")).toContain("自动生成");
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.profile.facts.find((f: any) => f.id === id).text).toBe(
      "像素塔防：一个人做的小体量塔防，已上架",
    );
  });

  it("内容很少时 get_context 说 thin，补齐后变好", async () => {
    const t = await chat(["我做游戏"]);
    const first = await t.call("profile_get_context", {});
    expect(first.readiness.level).toBe("thin");
    expect(first.materials).toEqual([]);
    await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "做独立游戏的人" },
          text: "做独立游戏的人",
          quote: "我做游戏",
        }),
        add({
          block: "projects",
          value: { title: "像素塔防", description: "一个人做的小体量塔防，已上架" },
          text: "像素塔防",
          quote: "我做游戏",
        }),
        add({
          block: "offers",
          value: { title: "关卡设计", description: "小体量游戏的关卡和节奏" },
          text: "关卡设计",
          quote: "我做游戏",
        }),
      ],
    });
    const mid = await t.call("profile_get_context", {});
    expect(["thin", "fair"]).toContain(mid.readiness.level);
  });

  it("联系方式不能写进页面", async () => {
    const t = await chat(["我微信 abc12345"]);
    const r = await t.call("profile_propose", {
      ops: [
        add({
          block: "about",
          value: { kind: "now", title: "现在", body: "加我微信：abc12345" },
          text: "加我微信：abc12345",
          quote: "我微信 abc12345",
        }),
      ],
    });
    expect(r.applied).toEqual([]);
    expect(r.rejected[0].message).toContain("联系方式");
  });

  it("没有 origin 的写入被契约拒绝，不是静默放过", async () => {
    const t = await chat(["x"]);
    await expect(
      t.call("profile_propose", {
        ops: [{ op: "add", block: "cover", value: { headline: "x" }, text: "x" }],
      }),
    ).rejects.toThrow();
  });

  it("看初稿要先满足必填清单；用户主动要看则放行，并自动放出预览和联系方式面板", async () => {
    const t = await chat(["我做游戏"]);
    const refused = await t.call("ui_set_stage", { stage: "review" });
    expect(refused.ok).toBe(false);
    expect(refused.missing.length).toBeGreaterThan(0);
    const ok = await t.call("ui_set_stage", { stage: "review", user_asked: true });
    expect(ok.ok).toBe(true);
    expect(ok.shown_automatically).toEqual(["整页预览", "联系方式面板"]);
    expect(t.emitted.map((e) => e.tool)).toEqual(
      expect.arrayContaining(["ui.set_stage", "ui.show_preview", "ui.open_contact_settings"]),
    );
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.stage).toBe("review");
    expect(view.checklist.entries.find((e: any) => e.key === "contact").done).toBe(true);
  });

  it("发布只能由本人在界面上点；冻结后改草稿不影响已发布的版本，撤回立即生效", async () => {
    const t = await chat(["我是做独立游戏的"]);
    const r = await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "独立游戏开发者" },
          text: "独立游戏开发者",
          quote: "我是做独立游戏的",
        }),
      ],
    });
    const id = r.applied[0].fact_id;
    expect((await t.call("ui_set_stage", { stage: "publish" })).ok).toBe(false);
    expect(
      (
        await app.request(`${origin}/api/me/profile/publish`, {
          method: "POST",
          headers: { "X-Test-User": t.userId },
        })
      ).status,
    ).toBe(403);
    expect((await get(null, `/profiles/${t.handle}/page`)).status).toBe(404);
    const pub = await post(t.userId, "/me/profile/publish", { public_page: true });
    expect(pub.status).toBe(200);
    const [stored] = await db.select().from(publications).where(eq(publications.userId, t.userId));
    expect(stored?.pageData).toMatchObject({
      layout: {
        blocks: expect.arrayContaining([expect.objectContaining({ factIds: [id], type: "cover" })]),
      },
      facts: [{ id, data: { headline: "独立游戏开发者" } }],
    });
    // 发布后再改草稿
    await post(
      t.userId,
      `/me/profile/facts/${id}`,
      { data: { headline: "改过的定位" }, text: "改过的定位" },
      "PATCH",
    );
    const seen = (await (await get(null, `/profiles/${t.handle}/page`)).json()) as any;
    expect(seen.viewer).toBe("anyone");
    expect(seen.profile.facts[0].data.headline).toBe("独立游戏开发者");
    expect(
      (await post(t.userId, `/me/profile/facts/${id}`, { audience: "owner" }, "PATCH")).status,
    ).toBe(200);
    const privatePage = (await (await get(null, `/profiles/${t.handle}/page`)).json()) as any;
    expect(privatePage.profile.facts).toHaveLength(0);
    // 撤回立即生效
    await post(t.userId, "/me/profile/facts/reject", { facts: [id] });
    const gone = (await (await get(t.userId, `/profiles/${t.handle}/page`)).json()) as any;
    expect(gone.profile.facts).toHaveLength(0);
  });

  it("每次发布都要重新确认是否对外公开，历史请求不默认授权", async () => {
    const t = await chat(["独立开发地图"]);
    const headline = "独立开发地图";
    await t.call("profile_propose", {
      ops: [add({ block: "cover", value: { headline }, text: headline, quote: headline })],
    });
    const path = `/profiles/${t.handle}/page`;
    const publish = (data: unknown) => post(t.userId, "/me/profile/publish", data);
    expect((await publish({ public_page: "false" })).status).toBe(422);
    const first = await publish({ public_page: true });
    expect(await first.json()).toMatchObject({
      public_page: true,
      public_profile: { meta: { view: "anyone" }, facts: [{ text: headline }] },
    });
    expect((await get(null, path)).status).toBe(200);
    for (const data of [undefined, {}, { public_page: false }]) {
      const next = await publish(data);
      expect(await next.json()).toMatchObject({ public_page: false, public_profile: null });
      expect((await get(null, path)).status).toBe(404);
      expect((await get(t.userId, path)).status).toBe(200);
    }
  });

  it("仅本人可见的内容不会出现在别人看到的页面上", async () => {
    const t = await chat(["我是做独立游戏的", "我平时喜欢像素画，这条别让外人看"]);
    const r = await t.call("profile_propose", {
      ops: [
        add({
          block: "cover",
          value: { headline: "独立游戏开发者" },
          text: "独立游戏开发者",
          quote: "我是做独立游戏的",
        }),
        add({
          block: "interests",
          value: { title: "像素画" },
          text: "像素画",
          quote: "这条别让外人看",
          audience: "owner",
        }),
      ],
    });
    expect(r.rejected).toEqual([]);
    const published = await post(t.userId, "/me/profile/publish", { public_page: true });
    const publishedBody = (await published.json()) as any;
    expect(publishedBody.public_profile.facts.map((f: any) => f.block)).toEqual(["cover"]);
    expect(JSON.stringify(publishedBody.public_profile)).not.toContain("像素画");
    const seen = (await (await get(null, `/profiles/${t.handle}/page`)).json()) as any;
    expect(seen.profile.facts.map((f: any) => f.block)).toEqual(["cover"]);
    const own = (await (await get(t.userId, `/profiles/${t.handle}/page`)).json()) as any;
    expect(own.profile.facts.map((f: any) => f.block).sort()).toEqual(["cover", "interests"]);
  });

  async function selectMaterials(userId: string, material_ids: string[]) {
    const path = "/me/profile/first-step";
    const { draft_version } = (await (await get(userId, path)).json()) as { draft_version: number };
    expect((await post(userId, path, { draft_version, material_ids }, "PUT")).status).toBe(200);
  }

  it("只列出本人已选材料，重传后的简历在勾选后才能读到正文", async () => {
    const t = await chat([]);
    const repo = randomUUID();
    const resume = randomUUID();
    await db.insert(materials).values([
      { userId: t.userId, kind: "file", status: "uploaded", title: "简历.pdf" },
      { userId: t.userId, id: repo, kind: "link", status: "ready", title: "RepoSpace" },
    ]);
    expect((await t.call("profile_get_context", {})).materials).toEqual([]);
    await selectMaterials(t.userId, [repo]);
    expect((await t.call("profile_get_context", {})).materials).toEqual([
      expect.objectContaining({ id: repo }),
    ]);
    await db.insert(materials).values({
      userId: t.userId,
      id: resume,
      kind: "file",
      status: "ready",
      title: "简历.pdf",
    });
    await db
      .insert(materialChunks)
      .values({ materialId: resume, seq: 0, text: "参与空间计算项目" });
    await selectMaterials(t.userId, [repo, resume]);
    const { materials: items } = await t.call("profile_get_context", {});
    expect(items).toHaveLength(2);
    expect(items).toContainEqual(
      expect.objectContaining({ id: resume, excerpt: "参与空间计算项目" }),
    );
  });

  it("来自资料的内容：必须带本人已解析好的资料作出处，原文对得上才生效", async () => {
    const t = await chat([]);
    const other = await chat([]);
    const mine = randomUUID();
    const theirs = randomUUID();
    await db.insert(materials).values([
      { id: mine, userId: t.userId, kind: "file", status: "ready", title: "简历.pdf" },
      { id: theirs, userId: other.userId, kind: "file", status: "ready", title: "别人的.pdf" },
    ]);
    await db.insert(materialChunks).values([
      { materialId: mine, seq: 0, text: "2023–2025 在星河互动担任主程序，负责引擎重构。" },
      { materialId: theirs, seq: 0, text: "别人的经历" },
    ]);
    await selectMaterials(t.userId, [mine]);
    const experience = { title: "主程序" };
    const run = (ops: ProposeOp[]) => t.call("profile_propose", { ops });
    // 没带出处
    let r = await run([
      add({
        origin: "material",
        block: "experience",
        value: experience,
        text: "星河互动 主程序",
        quote: "担任主程序",
      }),
    ]);
    expect(r.rejected[0].message).toContain("materialId");
    // 别人的资料读不到
    r = await run([
      add({
        origin: "material",
        block: "experience",
        value: experience,
        text: "星河互动 主程序",
        quote: "别人的经历",
        src: { kind: "file", materialId: theirs },
      }),
    ]);
    expect(r.rejected).toHaveLength(1);
    // 原文对不上 → 按推断处理
    r = await run([
      add({
        origin: "material",
        block: "experience",
        value: experience,
        text: "星河互动 主程序",
        quote: "带领二十人团队",
        src: { kind: "file", materialId: mine },
      }),
    ]);
    expect(r.applied[0].needs_confirm).toBe(true);
    expect(r.applied[0].note).toContain("资料");
    // 原文对得上 → 生效
    r = await run([
      add({
        origin: "material",
        block: "experience",
        value: { title: "主程序（引擎组）" },
        text: "星河互动 主程序",
        quote: "担任主程序，负责引擎重构",
        src: { kind: "file", materialId: mine, page: 1 },
      }),
    ]);
    expect(r.applied[0].needs_confirm).toBeUndefined();
    // 资料导入不推进访谈阶段
    const view = (await (await get(t.userId, "/me/profile/draft")).json()) as any;
    expect(view.stage).toBe("opening");
  });
});

describe("给模型的工具参数说明", () => {
  it("没有 $ref 和 $defs：模型看得到 ops 里每种操作的字段", async () => {
    const testDb = await createTestDb();
    const profile = createProfileModule(testDb.db as unknown as Db, async () => null, origin);
    for (const entry of profile.tools) {
      const text = JSON.stringify(entry.definition.inputSchema);
      expect(text, entry.definition.name).not.toContain("$ref");
      expect(text, entry.definition.name).not.toContain("$defs");
    }
    const propose = profile.tools.find((entry) => entry.definition.name === "profile_propose")!;
    const text = JSON.stringify(propose.definition.inputSchema);
    for (const word of ["origin", "quote", "place", "set_block", "pick"])
      expect(text).toContain(word);
    await testDb.pg.close();
  }, 60_000);
});
