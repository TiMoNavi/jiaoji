import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  DiscoveryFeed,
  PersonDetail,
  ProfileData,
  matchCardText,
  matchPersonCard,
  newBlockId,
  newFactId,
} from "@jiaoji/schema";
import { key } from "../scenes/stage.mjs";

function navigation(add) {
  about(add, "工程师，杭州", ["蓝牙", "嵌入式", "地图"]);
  for (const word of ["室内定位", "蓝牙测距", "轨迹校准", "现场测试", "看日志"])
    add("strengths", "evidence", { word }, word);
  const title = "拐角导航";
  const description = "负责蓝牙定位和转角校准";
  add(
    "experience",
    "evidence",
    {
      period: "2025.9 至今",
      location: "杭州",
      title,
      details: [description],
    },
    title + "，" + description,
  );
}

function bridges(add) {
  about(add, "在校学生，上海", ["纸结构", "承重", "手工"]);
  const built = [
    ["3 座", "能走人的纸桥", "本学期搭建"],
    ["62 kg", "最大承重", "最近一次测试"],
    ["4 人", "搭桥伙伴", "本次合作"],
  ].map(([value, label, basis]) =>
    add("stats", "evidence", { value, label, basis }, basis + "，" + label + " " + value),
  );
  const title = "看外壳哪里容易断";
  const description = "带上你的模型来找我";
  add("offers", "offer", { title, description, backedBy: built }, title + "，" + description);
}

function interests(add) {
  for (const title of ["沿河散步", "手绘地图", "慢慢走"])
    add("interests", "interest", { title }, title);
}

function about(add, value, tags) {
  add("about", "identity", { kind: "info", label: "身份", value }, value);
  add("about", "interest", { kind: "tags", tags }, tags.join("、"));
}

const samples = [
  {
    name: "乔木",
    handle: "qiaomu",
    headline: "把室内定位的误差，查到具体一个转角",
    reason: "你想校准手环，乔木调过定位。",
    kind: "help",
    fill: navigation,
  },
  {
    name: "知遥",
    handle: "zhiyao",
    headline: "用一张纸，搭能走人的桥",
    reason: "你做手环，知遥能帮看外壳。",
    kind: "help",
    fill: bridges,
  },
  {
    name: "周禾",
    handle: "zhouhe",
    reason: "你画步行图，周禾也爱手绘地图。",
    kind: "interest",
    fill: interests,
  },
];

function publishedPage({ name, handle, headline, fill }) {
  const facts = [];
  const blocks = [];
  function add(block, role, data, text) {
    const id = newFactId();
    const source = { kind: "withheld" };
    facts.push({ id, block, role, data, text, source, status: "confirmed", audience: "members" });
    const current = blocks.find((item) => item.type === block);
    if (current) current.factIds.push(id);
    else blocks.push({ id: newBlockId(), type: block, factIds: [id] });
    return id;
  }
  if (headline) add("cover", "identity", { headline }, headline);
  fill(add);
  const avatar = { src: "/api/avatars/" + handle + "?v=1", alt: name + "的头像" };
  return ProfileData.parse({
    owner: { displayName: name, handle, avatar },
    schemaVersion: 2,
    layout: { template: "manual", blocks },
    facts,
    meta: { view: "event", publishedNo: 1 },
  });
}

// 只从仓库内的虚构样稿取三张头像，页面和栏目均由产品组件绘制。
async function portraits() {
  const source = new URL(
    "../../../../../../docs/design/mockups/people-cards.html",
    import.meta.url,
  );
  const text = await readFile(source, "utf8");
  const start = "const P = ";
  const offset = text.indexOf(start);
  const end = text.indexOf(", deck =", offset);
  assert(offset >= 0 && end > offset, "样稿缺少人物数据");
  const rows = JSON.parse(text.slice(offset + start.length, end));
  assert.deepEqual(
    rows.map(({ n }) => n),
    samples.map(({ name }) => name),
  );
  return rows.map(({ h }) => {
    const images = [...h.matchAll(/data:image\/webp;base64,([A-Za-z0-9+/]+=*)"/gu)];
    assert.equal(images.length, 1, "每个人应有一张 WebP 头像");
    const bytes = Buffer.from(images[0][1], "base64");
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
    return bytes;
  });
}

function interestsOnly(page, card) {
  assert.equal(page.facts.length, 3);
  assert.deepEqual(
    page.layout.blocks.map((block) => block.type),
    ["interests"],
  );
  assert(page.facts.every((fact) => fact.block === "interests" && fact.role === "interest"));
  assert.deepEqual(card, {
    avatar: page.owner.avatar,
    tagline: "",
    identity: [],
    work: [],
    offers: [],
    needs: [],
    interests: page.facts.map(({ data }) => ({ title: data.title })),
  });
}

function candidate(sample, index) {
  const page = publishedPage(sample);
  const card = matchPersonCard(page, []);
  const { name, reason, handle, kind } = sample;
  if (name === "周禾") interestsOnly(page, card);
  assert(matchCardText(reason) === reason && [...reason].length <= 30);
  const keys = { id: key(801 + index), recommendation_id: key(901 + index), reason };
  const brief = { ...keys, name, handle, tagline: card.tagline, tags: card.tags };
  const detail = PersonDetail.parse({ brief, page, card, facts: page.facts });
  const person = { ...keys, display_name: name, kind, card };
  assert.equal(card.avatar?.src, page.owner.avatar.src);
  return { person, detail };
}

// 先由 searchState 校验原有活动、本人和授权，再替换这一批推荐及其对应的同场详情。
export async function useCardSamples(state) {
  const photos = await portraits();
  const rows = samples.map(candidate);
  const cards = rows.map(({ person }) => person);
  const details = new Map(rows.map(({ person, detail }) => [person.recommendation_id, detail]));
  const items = cards.map((person) => ({ kind: "person", person }));
  const feed = DiscoveryFeed.parse({ ...state.data.feed, items });
  assert(!feed.ended && !feed.paused);
  state.data = { ...state.data, cards, feed, details };
  const original = state.respond;
  state.respond = (input) => {
    const { path, method, url, role } = input;
    assert(method === "GET" || (method === "POST" && path.endsWith("/reaction")));
    if (!path.startsWith("/avatars/")) return original(input);
    const index = cards.findIndex(({ card }) => card.avatar.src === url.pathname + url.search);
    assert(index >= 0 && role === "member" && method === "GET");
    assert(state.lookups.includes(cards[index].recommendation_id), "未核对同场画像就读取了头像");
    return {
      body: photos[index],
      contentType: "image/webp",
      headers: { "cache-control": "private, no-store" },
    };
  };
}
