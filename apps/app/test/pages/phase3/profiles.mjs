import { MyHome, ProfileData } from "@jiaoji/schema";
import { me } from "../fixtures.mjs";

// 都是本人手填的虚构内容。四种公开页无需模型、资料库或开发预览站。
const people = {
  rich: ["linhe", "林禾"],
  simple: ["shiori", "知遥"],
  long: ["riveratlas", "一边散步一边画地图的河岸观察员"],
  plain: ["bythebridge", "桥边"],
};
export const profileKinds = Object.keys(people);
const updatedAt = "2031-09-16T03:30:00.000Z";

function picture(handle, number, alt) {
  const mediaId = "23c01d4a-32de-49dd-84d9-05894824b55" + number;
  return { mediaId, src: "/api/profiles/" + handle + "/media/" + mediaId, alt };
}

function maker() {
  const facts = [];
  const blocks = [];
  function add(block, role, data, text) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const id = "f_MAPRVER" + alphabet[facts.length];
    const source = { kind: "withheld" };
    facts.push({ id, block, role, text, data, source, status: "confirmed", audience: "public" });
    const current = blocks.find((item) => item.type === block);
    if (current) current.factIds.push(id);
    else blocks.push({ id: "b_RAVER" + alphabet[blocks.length], type: block, factIds: [id] });
    return id;
  }
  return { facts, blocks, add };
}

function bridge(add) {
  const headline = "我把纸桥的搭法画成图，第一次折也能跟得上。";
  add("cover", "identity", { greeting: "你好，", headline }, headline);
  const title = "纸桥折叠图";
  const description = "我负责画步骤图，伙伴试搭。第二版给桥面和桥墩用了两种颜色。";
  add(
    "projects",
    "evidence",
    { title, description, contribution: "member", stage: "prototype" },
    title,
  );
  const offer = "带一张纸来，我们一起试折最容易卡住的那一步。";
  add("collaboration", "offer", { title: "一起试折", description: offer }, offer);
}

function introduction(add) {
  const headline = "我为步行的人做地图，也把转弯提示做成会振动的手环。";
  const intro = "你上次问路，记住的是街名，还是路口那家面包店？我喜欢从这样的细节开始画图。";
  add("cover", "identity", { greeting: "你好，", headline, intro }, headline);
  const text = "交互设计师，周末常在河边走路。";
  add("about", "identity", { kind: "bio", text }, text);
  const tags = ["步行地图", "触觉交互", "手绘"];
  add("about", "interest", { kind: "tags", tags }, tags.join("、"));
  const now = "把转弯提示戴在手腕上";
  const paragraph = "正在试两种节奏。先让朋友闭眼分辨左右转，再带到熟悉的小路上边走边试。";
  add("about", "now", { kind: "now", position: now, paragraphs: [paragraph] }, paragraph);
}

function portfolio(add, image) {
  const task = "河岸步道导览设计";
  const details = ["和志愿者走过沿河的岔路。我负责画路线、标出坡道，再把看不懂的路口带回去重画。"];
  add("experience", "evidence", { period: "2030 年春", title: task, details }, task);
  const title = "转弯手环";
  const description = "两人一起做的原型。我画交互流程、设计振动节奏，搭档接好电机和电路。";
  add(
    "projects",
    "evidence",
    { title, description, contribution: "member", stage: "prototype" },
    title,
  );
  const map = "桥下的十分钟";
  const note = "设计一条沿河短路线，把桥洞、台阶和歇脚处画成一张可以对折的口袋地图。";
  const data = {
    title: map,
    description: note,
    contribution: "individual",
    ...(image && { image }),
  };
  const id = add("projects", "evidence", data, map);
  const offer = "给我看一张路径草图，我可以帮你找出最可能走错的路口。";
  add("offers", "offer", { title: "一起改路线图", description: offer, backedBy: [id] }, offer);
  const end = "带上你画的路线，我们各走一次，回来对照哪一步最让人犹豫。";
  add("collaboration", "offer", { title: "约一次试走", note: "半小时", description: end }, end);
}

export function profileFor(kind, view = "anyone") {
  const [handle, displayName] = people[kind];
  const owner = { handle, displayName };
  const { add, blocks, facts } = maker();
  if (kind === "rich") owner.avatar = picture(handle, 1, "林禾的插画头像");
  if (kind === "simple") bridge(add);
  else {
    introduction(add);
    portfolio(add, kind === "rich" ? picture(handle, 2, "沿河步道的折页示意图") : undefined);
  }
  return ProfileData.parse({
    schemaVersion: 2,
    owner,
    scope: "global",
    layout: { template: "manual", blocks },
    facts:
      view === "owner" ? facts.map((item) => ({ ...item, source: { kind: "user_edit" } })) : facts,
    meta: { view, publishedNo: 2, updatedAt },
  });
}

export function accountFor(kind, published = true) {
  const [handle, display_name] = people[kind];
  const id = me.id.slice(0, -1) + (profileKinds.indexOf(kind) + 2);
  return MyHome.parse({
    ...me,
    id,
    handle,
    display_name,
    created_at: "2030-12-30T02:00:00.000Z",
    has_avatar: kind === "rich" && published,
    avatar_version: kind === "rich" && published ? Date.parse(updatedAt) : null,
    public_page: published,
    share_path: published ? "/p/" + handle : null,
    profile_published_at: published ? updatedAt : null,
  });
}
