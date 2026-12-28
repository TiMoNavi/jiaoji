import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { matchGetPerson, newFactId, ProfileData } from "@jiaoji/schema";
import { it, expect, vi } from "vitest";
import { createMatchTools } from "../src/tools";
import { guarded } from "./fixtures/authorized-dialogue";

function forumFixture(db: Db) {
  const f = guarded(db);
  f.s.event.profile.template_id = "forum";
  f.s.event.profile.kind = "forum";
  const label = {
    id: newFactId(),
    role: "identity" as const,
    block: "about",
    text: "绘图、路线、坡度、尺寸",
  };
  const tender = { ...label, id: newFactId(), text: "工具采购", block: "cover" };
  f.other.rank.push(tender, label);
  f.other.cite.push(
    { ...tender, tags: ["工具"] },
    { ...label, tags: ["虚构", "绘图", "路线", "坡度", "尺寸"] },
  );
  const page = ProfileData.parse({
    schemaVersion: 2,
    owner: {
      displayName: "乔木",
      handle: "river",
      avatar: { src: "/api/avatars/river?v=1", alt: "" },
    },
    layout: { template: "manual", blocks: [] },
    facts: [],
    meta: { view: "event", publishedNo: f.other.pub_no },
  });
  Object.assign(f.policy.sources.profiles, { matchPage: async () => ({ page }) });
  f.data.profile = async () => ({
    id: f.s.target,
    name: "乔木",
    handle: "river",
    tagline: "工具采购",
    tags: ["虚构"],
    page,
  });
  return f;
}

it("论坛的浏览、简卡回看和 AI 回查同一个人都按本场证据去掉不可引用的字段", async () => {
  const database = await createTestDb();
  try {
    const f = forumFixture(database.db as unknown as Db);
    const [row] = (await f.browse()).people;
    const [again] = await f.match.cards(f.owner, [f.s.target]);
    for (const card of [row, again]) {
      expect(card).toMatchObject({
        name: "乔木",
        handle: "river",
        tags: ["绘图", "路线", "坡度"],
        tagline: "",
      });
      expect(card?.page?.owner.avatar?.src).toBe("/api/avatars/river?v=1");
    }
    const tool = createMatchTools(f.match).find((item) => item.auditName === "match.get_person")!;
    const result = await tool.run(
      { ...f.owner, turn: 1 },
      { id: f.s.target },
      { emitUi: vi.fn(async () => randomUUID()) },
    );
    expect(JSON.stringify(result)).not.toMatch(/采购|工具|虚构|river|handle|page/);
    const detail = matchGetPerson.output.parse(result);
    expect(detail.brief.tags).toEqual(["绘图", "路线", "坡度"]);
    expect(detail.facts.map((f) => f.text)).toContain("绘图、路线、坡度、尺寸");
  } finally {
    await database.pg.close();
  }
}, 60000);
