import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { DiscoveryFeed, MatchAnswer, PersonDetail, UiDirective } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { assertDisplayable, readEvidence, readSource } from "../meeting-evidence.mjs";
import { samplePhoto } from "./search-portraits.mjs";

const people = new Set(["乔木", "乔然", "陆寻", "游栩", "陈柠"]);

function verifySmall(brief, page) {
  if (brief.handle) assert.equal(brief.handle, page.owner.handle);
  if (!brief.page) return;
  const small = brief.page;
  assert.equal(small.meta.publishedNo, page.meta.publishedNo);
  assert.equal(small.owner.displayName, page.owner.displayName);
  assert.equal(small.owner.handle, page.owner.handle);
  assert(!small.facts.length && !small.layout.blocks.length);
  assert.deepEqual(samplePhoto(small), samplePhoto(page));
}

function verify(detail) {
  const { brief, page } = PersonDetail.parse(detail);
  assert(people.has(brief.name) && brief.id && brief.recommendation_id);
  assert(page?.meta.view === "event" && page.meta.publishedNo > 0);
  assert.equal(page.owner.displayName, brief.name);
  assert(!detail.contacts);
  verifySmall(brief, page);
  const image = samplePhoto(page);
  assert.equal(detail.card?.avatar?.src ?? brief.page?.owner.avatar?.src, image?.src);
  for (const fact of page.facts) {
    assert(fact.eventId == null || fact.eventId === eventId);
    assert(!["contact", "seeking"].includes(fact.block) && fact.role !== "seek");
    assert(fact.status === "confirmed" && fact.aiUse.includes("match_cite"));
  }
  assertDisplayable(detail);
  return brief.recommendation_id;
}

function bind(details, card) {
  const item = details.get(card.recommendation_id);
  assert(item && item.brief.id === card.id && item.brief.name === (card.name ?? card.display_name));
  verifySmall(card, item.page);
  assert.equal(card.card?.avatar?.src ?? card.page?.owner.avatar?.src, item.page.owner.avatar?.src);
  assert.equal(item.brief.reason, card.reason);
  return item;
}

function search(setup, dialogue, more) {
  const { result, notes } = dialogue;
  const [actions, choice] = result.actions;
  assert(actions.tool === "ui.show_people" && choice.tool === "ui.ask_choice");
  for (const action of result.actions) assert(UiDirective.safeParse(action).success);
  assert(notes.at(0).selected === "match.find" && notes.at(0).result.status === "ok");
  assert(result.reply?.trim() && setup.query.includes("室内定位漂移"));
  assert(actions.args.people.length >= 2 && more.length === actions.args.people.length);
  const details = new Map(setup.details.map((item) => [verify(item), item]));
  const answers = new Map(more.map((item) => [verify(item), item]));
  for (const person of actions.args.people) bind(answers, person);
  for (const list of [setup.feed, setup.team]) {
    assert(DiscoveryFeed.safeParse(list).success && list.event_id === eventId && !list.ended);
    for (const row of list.items) if (row.person) bind(details, row.person);
  }
  const cards = setup.feed.items.flatMap((row) => row.person ?? []);
  assert.equal(new Set(cards.map((item) => item.id)).size, 5);
  for (const [id, detail] of answers) {
    assert(!details.has(id), "刷卡、队伍和对话要各自使用本次签发的推荐号");
    details.set(id, detail);
  }
  const chat = {
    actions: [actions],
    choice,
    query: setup.query,
    reply: result.reply,
    detail: answers.get(actions.args.people[0].recommendation_id),
  };
  assertDisplayable([chat, setup.feed, setup.team]);
  return { chat, details, cards };
}

function question(setup, evidence, active) {
  const first = setup.details[0];
  verify(first);
  assert.equal(first.brief.name, "乔木");
  assert.equal(first.brief.id, active.brief.id);
  const texts = (detail) => detail.page.facts.map((item) => item.text);
  assert.deepEqual(texts(first), texts(active));
  assert(setup.prompt === "乔木做过哪些和室内定位有关的事？");
  assert.deepEqual(
    evidence.trace.map((call) => call.label),
    ["追问回答", "文案核对"],
  );
  const answer = MatchAnswer.parse(evidence.cloud);
  assert(answer.grounded && answer.answer.includes("拐角导航"));
  assertDisplayable(answer);
  return { prompt: setup.prompt, answer };
}

// 复用第一轮的虚构本人及已发布说明书，本次搜索结果、气泡和依据只取复核过的模型记录。
export async function findEvidence(input) {
  const previous = await readEvidence(input);
  const path = await realpath(input);
  const load = (name) => readSource(path, "people-revision-" + name);
  const [before, cloud, setup, record, result] = await Promise.all(
    ["a-setup", "a-cloud", "b-setup", "b-dialogue", "b-more"].map(load),
  );
  for (const item of [before, setup]) {
    assert(item.owner.userId === previous.owner.id && item.owner.eventId === eventId);
    assert(!item.need.hasPrivate);
  }
  const { chat, details, cards } = search(setup, record, result.more);
  const ask = question(before, cloud, bind(details, cards[0]));
  const { feed, team, group, need } = setup;
  return {
    ...previous,
    feed,
    team,
    group,
    need,
    chat,
    details,
    cards,
    ask,
    peer: chat.detail.brief,
  };
}
