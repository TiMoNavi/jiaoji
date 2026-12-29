/** 从仓库外读取经复核的虚构四问，只把页面需要的内容交给内存网关。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { PersonDetail, PlanetPeople, SkillChart, UiDirective, Uuid } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { assertDisplayable, readSource } from "../meeting-evidence.mjs";
import { accountFor } from "../profiles.mjs";

const root = fileURLToPath(new URL("../../../../../../", import.meta.url));
const kinds = ["person", "pair", "event"];
const people = ["林禾", "木槿", "乔然", "陆寻"];
const prompts = [/认识.*木工/u, /第一位.*能力图/u, /第一位.*对照/u, /全场.*木工.*手绘/u];
const sources = { about: "关于我", projects: "作品与案例", offers: "能给" };

function verifyEvents(row, last) {
  const { events, actions, reply, steps } = row;
  const [start, begin, action, finish, text, end] = events;
  assert(events.length === 6 && events.every((e, index) => e.id === last + index + 1));
  assert(start.type === "message.started" && start.data.role === "assistant");
  assert(begin.type === "tool.started" && finish.type === "tool.finished" && finish.data.ok);
  assert(begin.data.call_id === finish.data.call_id && begin.data.tool === finish.data.tool);
  assert(steps.length === 1 && steps[0].tool === begin.data.tool);
  assert(steps[0].tool === (row.n === 0 ? "match.find" : "ui.show_skills"));
  assert(action.type === "ui.directive" && actions.length === 1);
  assert(isDeepStrictEqual(UiDirective.parse(action.data), actions[0]));
  assert(isDeepStrictEqual(action.data, actions[0]));
  assert(text.type === "message.delta" && text.data.delta === reply);
  assert(end.type === "message.done" && end.data.finish_reason === "stop");
  assert([text, end].every((e) => e.data.message_id === start.data.message_id));
  return end.id;
}

// 这次复审只删掉了一句与本人实践记录相矛盾的说法，不能重写或补全模型答复。
function verifyReply(row, line, index) {
  const { n, question, ms, raw, reply } = row;
  assert(n === index && line.i === index && ms > 0 && prompts[index].test(question));
  assert(line.question === question && line.raw === raw && line.reply === reply);
  assert(reply.trim() && [...reply].length <= 80);
  assert(!/图已经放进|工具已完成|排名|评分|不会/u.test(reply));
  if (raw === reply) return;
  assert(index === 2);
  const parts = raw.match(/[^。]+。/gu);
  assert(parts?.join("") === raw && parts.length === 3);
  assert(/产品设计.*双方.*只有自述/u.test(parts[1]) && parts[0] + parts[2] === reply);
}

// 定稿只有推荐对象的完整同场页面。另三人只能核对这轮已经获准的两份列表。
function verifyPublishedPage(page, facts, card) {
  assert(page.meta.publishedNo === card.pub_no && page.scope === "global");
  assert(isDeepStrictEqual(facts, card.cite));
  const approved = page.facts.map(({ id, role, block, text, status, audience, eventId, aiUse }) => {
    assert(status === "confirmed" && audience === "event" && eventId === null);
    assert(aiUse.includes("match_rank") && aiUse.includes("match_cite"));
    return { id, role, block, text };
  });
  assert(isDeepStrictEqual(approved, card.cite));
}

function verifyPortrait({ cards, details, rows }) {
  const { tool, args } = rows[0].actions[0];
  const { conclusion, run_id } = rows[0].steps[0].result;
  assert(tool === "ui.show_people" && args.run_id === run_id && args.people.length === 1);
  const [found] = args.people;
  const card = cards[2];
  assert(found.id === card.user_id && found.name === card.display_name);
  assert(details.length === 1 && !found.avatar);
  const { brief, page, contacts } = PersonDetail.parse(details[0]);
  assert(!contacts && !page.owner.avatar && page.meta.view === "event");
  assert(brief.recommendation_id === found.recommendation_id && brief.id === found.id);
  assert(brief.name === found.name && page.owner.displayName === found.name);
  assert(brief.handle && page.owner.handle === brief.handle);
  verifyPublishedPage(page, details[0].facts, card);
  const [basis] = conclusion.facts;
  assert(
    conclusion.kind === "people" && basis.name === found.name && basis.quote === found.evidence,
  );
  assert(card.cite.some((f) => f.text === basis.quote && f.block === "projects"));
  assert(rows[0].reply.includes(found.name) && rows[0].reply.includes(basis.quote));
  assert(basis.quote.includes("木工") && card.cite.some((f) => f.text === found.tagline));
  return found;
}

function verifyPublications(cards) {
  const roles = {
    cover: "identity",
    about: "identity",
    projects: "evidence",
    offers: "offer",
    interests: "interest",
  };
  // 这四人用同一份授权设置首次发布。不同授权批次、排序和引用不同的样例不能混用。
  const revision = cards[0].consent_revision;
  assert(
    typeof revision === "string" && /^[a-f0-9]{64}$/u.test(revision) && !/^0+$/u.test(revision),
  );
  const ids = new Set();
  for (const card of cards) {
    assert(card.pub_no === 1 && card.consent_revision === revision);
    assert(card.cite.length === 5 && isDeepStrictEqual(card.cite, card.rank));
    assert(new Set(card.cite.map((f) => f.block)).size === card.cite.length);
    for (const { id, text, block, role } of card.cite) {
      assert(typeof id === "string" && id && !ids.has(id));
      assert(Object.hasOwn(roles, block) && roles[block] === role);
      assert(typeof text === "string" && text.trim());
      ids.add(id);
    }
  }
}

function verifyRoster({ cards, owner, prepared }) {
  assert(owner.userId === accountFor("rich").id && owner.eventId === eventId);
  assert(Uuid.safeParse(owner.conversationId).success);
  assert(
    isDeepStrictEqual(
      cards.map((c) => c.display_name),
      people,
    ),
  );
  assert(cards[0].user_id === owner.userId && new Set(cards.map((c) => c.user_id)).size === 4);
  verifyPublications(cards);
  const planet = PlanetPeople.parse(prepared.planet);
  assert(planet.event_id === eventId && planet.visible && !planet.paused);
  assert(
    planet.items.length === 3 && new Set(planet.items.map((p) => p.recommendation_id)).size === 3,
  );
  for (const card of cards.slice(1)) {
    const member = planet.items.find((p) => p.id === card.user_id);
    assert(member && !member.avatar && member.display_name === card.display_name);
  }
  return planet;
}

// 从准许引用的原始条目还原每行。一个人同一能力可有多条依据，全场人数只算一次。
function expectedEvidence(cards, skill) {
  return cards.flatMap((card) =>
    card.cite
      .filter((f) => Object.hasOwn(sources, f.block) && f.text.includes(skill))
      .map((f) => ({
        person_id: card.user_id,
        fact_id: f.id,
        quote: f.text,
        source: "已发布画像 · " + sources[f.block],
        kind: f.block === "projects" || /我负责|我做过/u.test(f.text) ? "practice" : "statement",
      })),
  );
}

function verifyBasis(facts, row, who, evidence) {
  const rows = facts.filter((f) => f.skill === row.skill && f.who === who);
  if (!evidence.length) return assert(rows.length === 0);
  assert(rows.length === 1);
  const [fact] = rows;
  if (who === "全场") assert(fact.count === row.count);
  else {
    assert(fact.count === evidence.length);
    assert(fact.practice === evidence.filter((e) => e.kind === "practice").length);
    assert(fact.statement === evidence.length - fact.practice);
  }
  assert(
    fact.quotes.length &&
      fact.quotes.every((q) => evidence.some((e) => e.kind === q.kind && e.quote === q.quote)),
  );
}

function verifyData(chart, cards, facts, index) {
  assert(chart.rows.length === [4, 6, 10][index] && facts.length === [4, 8, 10][index]);
  assert(new Set(chart.rows.map((r) => r.skill)).size === chart.rows.length);
  assert(chart.rows.reduce((n, r) => n + r.evidence.length, 0) === [4, 9, 18][index]);
  for (const row of chart.rows) {
    const expected = expectedEvidence(cards, row.skill);
    assert(expected.length && expected.length === row.evidence.length);
    assert(expected.every((f) => row.evidence.some((e) => isDeepStrictEqual(e, f))));
    if (chart.kind === "event") {
      assert(row.count === new Set(expected.map((e) => e.person_id)).size);
      verifyBasis(facts, row, "全场", expected);
    } else {
      assert(row.count === expected.length);
      for (const person of chart.people) {
        const proof = expected.filter((e) => e.person_id === person.id);
        verifyBasis(facts, row, person.self ? "你" : "TA", proof);
      }
    }
  }
}

function verifyChart({ owner, cards, rows }, chart, index) {
  const action = rows[index + 1].actions[0];
  const { args, directive_id } = action;
  const { delivered, conclusion } = rows[index + 1].steps[0].result;
  assert(delivered && conclusion.kind === chart.kind && chart.kind === kinds[index]);
  assert(action.tool === "ui.show_skills" && args.kind === chart.kind);
  assert(args.event_id === eventId && args.conversation_id === owner.conversationId);
  assert(args.person_id === (index === 2 ? undefined : cards[2].user_id));
  const group = [[cards[2]], [cards[0], cards[2]], cards][index];
  assert(group.length === chart.people.length);
  for (const [i, member] of chart.people.entries()) {
    assert(group[i].user_id === member.id && member.self === (member.id === owner.userId));
    assert(member.name === (member.self ? "你" : group[i].display_name));
  }
  const [salt] = directive_id.split(".");
  assert(Uuid.safeParse(salt).success);
  const hash = createHash("sha256")
    .update(salt + JSON.stringify(chart))
    .digest("hex");
  assert(directive_id === salt + "." + hash);
  verifyData(chart, group, conclusion.facts, index);
  return directive_id;
}

function verifyClaims(rows, charts) {
  const [person, pair, event] = charts.map((chart) => new Map(chart.rows.map((r) => [r.skill, r])));
  assert(/做过木工.*手绘.*自述/u.test(rows[1].reply));
  for (const [skill, expected] of [
    ["木工", "practice"],
    ["展架", "practice"],
    ["手绘", "statement"],
    ["产品设计", "statement"],
  ]) {
    assert(
      rows[1].reply.includes(skill) && person.get(skill).evidence.every((e) => e.kind === expected),
    );
  }
  assert(/你做过产品设计.*TA做过木工/u.test(rows[2].reply));
  assert(!/双方.*只有自述/u.test(rows[2].reply));
  for (const [i, skill] of ["产品设计", "木工"].entries()) {
    const id = charts[1].people[i].id;
    assert(pair.get(skill).evidence.some((e) => e.person_id === id && e.kind === "practice"));
  }
  const counts = [...rows[3].reply.matchAll(/(\d+)\s*人(?:写了|提到)(木工|手绘)/gu)];
  assert(counts.length === 2 && new Set(counts.map((m) => m[2])).size === 2);
  assert(rows[3].reply.match(/\d+/gu)?.length === counts.length);
  for (const [, count, skill] of counts) assert(event.get(skill).count === Number(count));
}

function verify(source) {
  const { owner, rows, lines } = source;
  assert(rows.length === 4 && lines.length === 4 && source.charts.length === 3);
  const planet = verifyRoster(source);
  let last = 0;
  for (const [i, row] of rows.entries()) {
    verifyReply(row, lines[i], i);
    last = verifyEvents(row, last);
  }
  const found = verifyPortrait(source);
  const charts = source.charts.map((value) => SkillChart.parse(value));
  const stamps = charts.map((chart, i) => verifyChart(source, chart, i));
  verifyClaims(rows, charts);
  // 个别已验过的图表摘要里恰好连着 11 位数字。仅在隐私检查时替换这三个完整标记。
  const turns = rows.map(({ question, reply, events, actions }) => ({
    question,
    reply,
    events,
    actions,
  }));
  const safe = JSON.stringify(turns, (key, value) =>
    key === "directive_id" && stamps.includes(value) ? "verified" : value,
  );
  assertDisplayable([planet, JSON.parse(safe), source.details, charts, source.cards, lines]);
  return { owner, rows: turns, planet, charts, found };
}

export function checkedAssistant(source) {
  try {
    return verify(source);
  } catch (failure) {
    const where = failure.stack?.match(/assistant-source\.mjs:\d+/u)?.[0] ?? "";
    throw new Error("助手四问、引用、图表或展示范围没有通过核对 " + where);
  }
}

export async function readAssistant(input) {
  const file = await realpath(input).catch(() => null);
  assert(
    file && basename(file) === "people-r4-assistant-b2-final.json",
    "须指定仓库外的第四轮定稿",
  );
  const part = relative(await realpath(root), file);
  assert(isAbsolute(part) || part.startsWith(".." + sep), "模型记录不得放入仓库");
  return checkedAssistant(await readSource(dirname(file), basename(file, ".json")));
}
