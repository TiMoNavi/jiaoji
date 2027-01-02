import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProposeInput } from "@jiaoji/schema";
import { firstRoom, resume, project, link } from "./first-step-fixture";
import { createFact } from "./visibility-fixture";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60000);
afterAll(async () => storage?.pg.close());

function entry(document: typeof resume | typeof link) {
  const src =
    "url" in document
      ? { kind: "link", materialId: document.id, url: document.url }
      : { kind: "file", materialId: document.id, page: 1 };
  return {
    op: "add",
    block: "experience",
    value: { title: document.text },
    origin: "material",
    text: document.text,
    quote: document.text,
    src,
  };
}

for (const document of [resume, project, link])
  it(
    document.title + " 只向本人返回摘录和来源，修改后仍可核对原证据，移除后旧发布也隐藏",
    async () => {
      const { service, id, save, read, edit } = firstRoom(db);
      await save({ material_ids: [document.id], display_name: "林禾", interest: "画地图" });
      const ctx = await service.context(id);
      expect(ctx.materials.map((m) => m.id)).toEqual([document.id]);
      expect(ctx.first_step.next).toBe("interview");
      const operation = entry(document);
      const added = await service.propose(id, ProposeInput.parse({ ops: [operation] }), {
        actor: "ai",
      });
      const fact = added.applied[0]?.fact_id;
      expect(fact).toBeDefined();
      const proof = { id: fact, origin: "material", quote: document.text, source: operation.src };
      expect((await read()).evidence).toContainEqual(expect.objectContaining(proof));
      expect(
        (await edit(id, fact!, { text: "负责路线图例核对", data: { title: "负责路线图例核对" } }))
          .status,
      ).toBe(200);
      expect((await read()).evidence).toContainEqual(
        expect.objectContaining({ ...proof, edited: true }),
      );
      const replacement = ProposeInput.parse({
        ops: [{ op: "set", fact, value: { title: "模型改动" } }],
      });
      const failed = await service.propose(id, replacement, { actor: "ai" });
      expect(failed.rejected[0]?.code).toBe("user_locked");
      await createFact(service, id);
      const published = await service.publish(id, true);
      const body = JSON.stringify(published.public_profile);
      expect(body).toContain("负责路线图例核对");
      expect(body).not.toContain(document.id);
      expect(body).not.toContain(document.text);
      await service.reject(id, [fact!]);
      expect((await read()).evidence.map((e) => e.id)).not.toContain(fact);
      expect(JSON.stringify(await service.published(id))).not.toContain("负责路线图例核对");
    },
  );

it("首次选择前不读旧材料，不接收引用旧材料的写入；跳过或撤销后仍只返回当下选择", async () => {
  const { service, id, source, save, api } = firstRoom(db);
  const selection = () => api.interviewSelection({ user_id: id });
  const ctx = await service.context(id);
  expect(ctx.materials).toEqual([]);
  const input = ProposeInput.parse({ ops: [entry(resume)] });
  const result = await service.propose(id, input, { actor: "ai" });
  expect(result.rejected).toHaveLength(1);
  expect(source.requests).toBe(0);
  expect(await selection()).toEqual({ material_ids: [] });
  await save({ material_ids: [link.id, resume.id] });
  expect(await selection()).toEqual({ material_ids: [link.id, resume.id] });
  expect(await api.interviewSelection({ user_id: randomUUID() })).toEqual({ material_ids: [] });
  await save({ material_ids: [] });
  expect(await selection()).toEqual({ material_ids: [] });
});

it("摘要加载期间本人撤销资料，旧摘要不能进入下一轮访谈", async () => {
  const room = firstRoom(db);
  await room.save({ material_ids: [resume.id] });
  const original = room.materials.digest;
  room.materials.digest = async (query) => {
    room.materials.digest = original;
    const output = await original(query);
    await room.save({ material_ids: [] });
    return output;
  };
  const ctx = await room.service.context(room.id);
  expect(ctx.materials).toEqual([]);
  expect(JSON.stringify(ctx)).not.toContain(resume.text);
});

it("无材料时访谈只从本人确认的小经历开始，不能外搜或把取不到的对话当作原话", async () => {
  const { service, id, save } = firstRoom(db);
  await save({ material_ids: [], interest: "闭店前逛书店" });
  const ctx = await service.context(id);
  expect(ctx.materials).toEqual([]);
  expect(ctx.first_step.prompt).toContain("经历");
  expect(ctx.first_step.prompt).toContain("不外搜");
  const text = "没有得到证实的经历";
  const input = ProposeInput.parse({
    ops: [
      { op: "add", origin: "said", text, quote: text, block: "experience", value: { title: text } },
    ],
  });
  const result = await service.propose(id, input, { actor: "ai", userTexts: async () => null });
  expect(result.applied[0]?.needs_confirm).toBe(true);
  await createFact(service, id);
  const released = await service.publish(id, true);
  expect(JSON.stringify(released.public_profile)).not.toContain(text);
});

it("拒绝冒用资料种类、伪造来源网址和不匹配的材料编号，未选资料不进入助理上下文", async () => {
  const room = firstRoom(db);
  const { service, id } = room;
  const operation = entry(link);
  const src = operation.src;
  const ops = [
    { ...operation, src: { ...src, url: "https://invented.example" } },
    { ...operation, src: { kind: "file", materialId: link.id } },
    { ...operation, src: { ...src, materialId: randomUUID() } },
    { ...operation, origin: "inferred" },
  ];
  for (const op of ops) {
    const result = await service.propose(id, ProposeInput.parse({ ops: [op] }), { actor: "ai" });
    expect(result.rejected).toHaveLength(1);
  }
  await room.save({ material_ids: [resume.id] });
  const failed = await service.propose(id, ProposeInput.parse({ ops: [entry(project)] }), {
    actor: "ai",
  });
  expect(failed.rejected).toHaveLength(1);
  expect(JSON.stringify(await service.context(id))).not.toContain(project.text);
});

it("原文核对失败用推断标识，收回访谈用途后，复盘、卡片和补问不能继续带出原文", async () => {
  const { service, id, save } = firstRoom(db);
  await save({ material_ids: [resume.id] });
  const op = { ...entry(resume), quote: "没有原文依据的头衔" };
  const result = await service.propose(id, ProposeInput.parse({ ops: [op] }), { actor: "ai" });
  const fact = result.applied[0]?.fact_id;
  if (!fact) throw new Error("缺少待确认的推断");
  expect(result.applied[0]?.needs_confirm).toBe(true);
  await service.userEdit(id, fact, { aiUse: [] });
  const stage = await service.setStage(id, { stage: "review", user_asked: true });
  expect(JSON.stringify(stage)).not.toContain(resume.text);
  expect(JSON.stringify(stage)).not.toContain(fact);
});

it("撤销选材后，来自它的待确认推断只留在本人草稿，不出现在访谈、复盘、补问和旧卡", async () => {
  const { service, id, save, read } = firstRoom(db);
  await save({ material_ids: [resume.id] });
  const op = { ...entry(resume), quote: "未经核对的头衔" };
  const result = await service.propose(id, ProposeInput.parse({ ops: [op] }), { actor: "ai" });
  const fact = result.applied[0]?.fact_id;
  if (!fact) throw new Error("缺少推断");
  expect(result.applied[0]?.needs_confirm).toBe(true);
  expect(JSON.stringify(await service.context(id))).toContain(resume.text);
  await save({ material_ids: [] });
  expect((await read()).evidence.some((entry) => entry.id === fact)).toBe(true);
  expect(JSON.stringify(await service.view(id))).toContain(resume.text);
  await expect(service.factsDigest(id, [fact])).rejects.toThrow("找不到");
  const stage = await service.setStage(id, { stage: "review", user_asked: true });
  for (const result of [await service.context(id), await service.digest(id), stage]) {
    expect(JSON.stringify(result)).not.toContain(resume.text);
    expect(JSON.stringify(result)).not.toContain(fact);
  }
  const input = ProposeInput.parse({ ops: [{ op: "remove", fact }] });
  const stale = await service.propose(id, input, { actor: "ai" });
  expect(stale.rejected[0]?.code).toBe("not_found");
  await service.confirm(id, [fact]);
  expect(JSON.stringify(await service.context(id))).toContain(resume.text);
  await service.reject(id, [fact]);
  expect(JSON.stringify(await service.digest(id))).not.toContain(resume.text);
});

it("已确认的事实可继续帮本人编辑，撤销选材后确认卡不传回旧原文", async () => {
  const { service, id, save } = firstRoom(db);
  await save({ material_ids: [resume.id] });
  const op = { ...entry(resume), text: "核对路线" };
  const result = await service.propose(id, ProposeInput.parse({ ops: [op] }), { actor: "ai" });
  const fact = result.applied[0]?.fact_id;
  if (!fact) throw new Error("缺少事实");
  await service.confirm(id, [fact]);
  expect((await service.factsDigest(id, [fact]))[0]?.quote).toBe(resume.text);
  await save({ material_ids: [] });
  const items = await service.factsDigest(id, [fact]);
  expect(items[0]?.text).toBe("核对路线");
  expect(items[0]?.quote).toBeUndefined();
});

for (const reason of ["本人从资料库撤回原件", "资料服务暂时不可用"]) {
  it(reason + "时保留本人草稿和已确认事实，访谈不能复用未确认推断或旧引文", async () => {
    const room = firstRoom(db);
    const { service, id, save } = room;
    await save({ material_ids: [resume.id, project.id] });
    const ops = [
      { ...entry(resume), quote: "错误的原话" },
      { ...entry(project), text: "步行图例设计", value: { title: "步行图例设计" } },
    ];
    const input = ProposeInput.parse({ ops });
    const result = await service.propose(id, input, { actor: "ai" });
    const pending = result.applied[0]?.fact_id;
    const approved = result.applied[1]?.fact_id;
    if (!pending || !approved) throw new Error("缺少测试事实");
    await service.confirm(id, [approved]);
    if (reason === "资料服务暂时不可用") room.source.unavailable = true;
    else room.documents.splice(0, 2);
    const stage = await service.setStage(id, { stage: "review", user_asked: true });
    const marks = await service.factsDigest(id, [approved]);
    expect(marks[0]?.text).toBe("步行图例设计");
    expect(marks[0]?.quote).toBeUndefined();
    await expect(service.factsDigest(id, [pending])).rejects.toThrow("找不到");
    for (const page of [await service.context(id), await service.digest(id), stage]) {
      expect(JSON.stringify(page)).not.toContain(resume.text);
      expect(JSON.stringify(page)).not.toContain(pending);
      expect(JSON.stringify(page)).not.toContain(project.text);
    }
    expect((await service.context(id)).first_step.prompt).toContain("不外搜");
    const stale = ProposeInput.parse({ ops: [{ op: "remove", fact: pending }] });
    expect((await service.propose(id, stale, { actor: "ai" })).rejected[0]?.code).toBe("not_found");
    expect(JSON.stringify(await service.view(id))).toContain(resume.text);
    expect((await room.read()).material_ids).toEqual([resume.id, project.id]);
  });
}

it("确认卡前先校验文字写入，不能把本场需要或未审核图片做成可点击项", () => {
  const { service } = firstRoom(db);
  for (const writes of [
    { block: "seeking", value: { title: "今天请教咖啡冲煮" }, text: "今天请教咖啡冲煮" },
    {
      block: "gallery",
      value: { image: { src: "https://unauthorized.example/photo" } },
      text: "未检查照片",
    },
  ]) {
    expect(() => service.validateWrites([{ options: [{ label: "选项", writes }] }])).toThrow(
      "选项",
    );
  }
});

it("略过资料后，访谈不再请求资料服务。未进入选图阶段不将照片描述放进文字访谈", async () => {
  const room = firstRoom(db);
  const existing = await room.service.context(room.id);
  expect(existing.materials.map((item) => item.id)).not.toContain(room.photo.id);
  await room.save({ material_ids: [], interest: "雨天散步" });
  const prior = room.source.requests;
  const context = await room.service.context(room.id);
  expect(context.materials).toHaveLength(0);
  expect(room.source.requests).toBe(prior);
});

it("已经读取中的材料被本人取消，旧访谈写入必须重新核对最新选择", async () => {
  const room = firstRoom(db);
  await room.save({ material_ids: [resume.id] });
  room.source.duringRead = () => room.save({ material_ids: [] });
  const input = ProposeInput.parse({ ops: [entry(resume)] });
  const result = await room.service.propose(room.id, input, { actor: "ai" });
  expect(result.rejected).toHaveLength(1);
  expect((await room.read()).evidence).toHaveLength(0);
  expect((await room.read()).material_ids).toEqual([]);
});

it("默认名和独立画像名都只在本人重新发布后生效，后续账号改名只更新未单独取名的草稿", async () => {
  const room = firstRoom(db);
  const id = room.id;
  await createFact(room.service, id);
  await room.service.publish(id, true);
  room.names.set(id, "小顾");
  expect((await room.service.published(id))?.owner.displayName).toBe("顾岚");
  expect((await room.service.view(id)).profile.owner.displayName).toBe("小顾");
  await room.service.publish(id, true);
  expect((await room.service.published(id))?.owner.displayName).toBe("小顾");
  await room.save({ material_ids: [], display_name: "枫叶" });
  expect((await room.service.published(id))?.owner.displayName).toBe("小顾");
  expect((await room.service.view(id)).profile.owner.displayName).toBe("枫叶");
  await room.service.publish(id, true);
  room.names.set(id, "小顾同学");
  expect((await room.service.published(id))?.owner.displayName).toBe("枫叶");
  expect((await room.read()).display_name).toBe("枫叶");
});
