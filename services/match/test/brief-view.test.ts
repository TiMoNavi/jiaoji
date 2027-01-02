import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { newFactId, ProfileCandidate, ProfileData } from "@jiaoji/schema";
import { approvedFields, photoForBrief } from "../src/service/brief-view";
import type { MatchContext } from "../src/types";

const eventId = randomUUID();
const mediaId = randomUUID();
const context: MatchContext = {
  eventId,
  template: "forum",
  phaseVersion: 1,
  phaseGap: false,
  title: "社群交流",
  description: "",
  audience: "",
};

it("简卡仅保留当前发布号和看图所需的头像地址，不附整页或自填图注", () => {
  const src = "/api/profiles/river/media/" + mediaId + "?event_id=" + eventId;
  const img = { src, alt: "图注不可外带" };
  const brief = photoForBrief("溪桥", eventId, 8, img);
  expect(brief.handle).toBe("river");
  expect(ProfileData.parse(brief.page)).toMatchObject({
    facts: [],
    scope: "event:" + eventId,
    meta: { view: "event", publishedNo: 8 },
    owner: { handle: "river", avatar: { src, mediaId, alt: "" } },
    layout: { blocks: [] },
  });
  expect(photoForBrief("溪桥", eventId, 8, { src: "/api/avatars/river?v=4", alt: "" }).handle).toBe(
    "river",
  );
  expect(photoForBrief("溪桥", eventId, undefined, img)).toEqual({});
  expect(photoForBrief("溪桥", randomUUID(), 8, img)).toEqual({});
  expect(photoForBrief("溪桥", eventId, 8, { ...img, mediaId: randomUUID() })).toEqual({});
  for (const extra of ["?event_id=" + eventId, "#a", "&event_id=" + eventId])
    expect(photoForBrief("溪桥", eventId, 8, { ...img, src: src + extra })).toEqual({});
});

it("简卡标签只摘本条可引的关于我，去重、去账号、去论坛采购线索，最多三个", () => {
  const record = {
    id: newFactId(),
    text: "手绘地图、旧书、磨木、云图",
    role: "identity",
    block: "about",
  };
  const tags = ["手绘地图", "手绘地图", "附件", "旧书", "磨木", "云图"];
  const forum = { ...record, id: newFactId(), text: "工具采购" };
  const contact = { ...record, id: newFactId(), text: "微博号：不应外带" };
  const profile = ProfileCandidate.parse({
    user_id: randomUUID(),
    pub_no: 2,
    rank: [forum, contact, record],
    cite: [
      { ...forum, tags: ["工具"] },
      { ...contact, tags: ["微博号"] },
      { ...record, tags },
    ],
  });
  expect(approvedFields(profile, context).tags).toEqual(["手绘地图", "旧书", "磨木"]);
  profile.rank.pop();
  expect(approvedFields(profile, context).tags).toEqual([]);
  profile.rank.push({ ...profile.cite[2]!, text: "旧书、手绘地图" });
  expect(approvedFields(profile, context).tags).toEqual([]);
});
