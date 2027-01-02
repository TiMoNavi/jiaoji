/** 只接受这一场、这四人、同一段对话的已核对记录。任何校验失败都不回显材料。 */
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { PersonDetail, PlanetPeople, SkillChart, UiDirective, Uuid } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { assertDisplayable, readSource } from "../meeting-evidence.mjs";
import { accountFor } from "../profiles.mjs";

const questions = [
  "日程里项目路演几点开始，在哪里？",
  "想认识做投资的人",
  "看看第一位的个人能力图",
  "把我和第一位放在一张图里对照一下",
  "全场的人都会什么？给我看看图表",
];
const expected = [
  "activity.schedule",
  "match.find",
  "ui.show_skills",
  "ui.show_skills",
  "ui.show_skills",
];
const kinds = ["person", "pair", "event"];

function verifyTurns(rows) {
  let last = 0;
  assert(rows.length === questions.length);
  for (const [index, turn] of rows.entries()) {
    const { question, reply, events, actions, steps } = turn;
    assert(question === questions[index] && turn.n === index && turn.ms > 0);
    assert(reply.trim() && [...reply].length <= 80);
    assert(steps.some((step) => step.tool === expected[index]));
    assert(events[0].type === "message.started" && events.at(-1).data.finish_reason === "stop");
    const directives = [],
      parts = [],
      calls = new Map();
    for (const { type, data, id } of events) {
      assert(id === ++last);
      if (type === "ui.directive") directives.push(UiDirective.parse(data));
      else if (type === "message.delta") parts.push(data.delta);
      else if (type === "tool.started") calls.set(data.call_id, data.tool);
      else if (type === "tool.finished") {
        assert(data.ok && data.tool === calls.get(data.call_id));
        calls.delete(data.call_id);
      } else assert(["message.started", "message.done"].includes(type));
    }
    assert(!calls.size && isDeepStrictEqual(directives, actions) && reply === parts.join(""));
    for (const item of actions) {
      assert(
        item.tool === "ui.ask_choice" ||
          item.tool === (index === 1 ? "ui.show_people" : "ui.show_skills"),
      );
      assert(index > 0 || item.tool === "ui.ask_choice");
    }
  }
}

function verifySchedule({ schedule, rows }) {
  assert(schedule.open && schedule.kind === "schedule" && schedule.config.items.length === 1);
  const [{ title, starts_at, ends_at, track, location }] = schedule.config.items;
  assert(
    title === "项目路演" &&
      starts_at === "2031-09-16T07:00:00.000Z" &&
      ends_at === "2031-09-16T08:10:00.000Z",
  );
  assert(track === "主会场" && location === "二楼报告厅");
  const answer = rows[0].reply;
  assert(
    [title, "下午3:00开始", "4:10结束", track, location].every((part) => answer.includes(part)),
  );
  return { title, starts_at, ends_at, track, location };
}

function verifyPerson(detail, shown, cards) {
  const { page, brief, contacts } = PersonDetail.parse(detail);
  assert(!contacts && page.meta.view === "event" && page.meta.publishedNo > 0);
  assert(brief.id === shown.id && brief.recommendation_id === shown.recommendation_id);
  assert(brief.name === shown.name && page.owner.displayName === shown.name && !page.owner.avatar);
  const source = cards.find((c) => c.user_id === brief.id);
  assert(source.display_name === shown.name);
  for (const fact of page.facts) {
    assert(!["contact", "seeking"].includes(fact.block));
    assert(fact.status === "confirmed" && fact.aiUse.includes("match_cite"));
    assert(source.cite.some((f) => f.id === fact.id && f.text === fact.text));
  }
}

// 从四份获准展示的资料逐项手数。全场按人去重，个人及双方按原话去重。
const counts = [
  { 财务分析: 2, 用户访谈: 2, 路演辅导: 1 },
  { 产品设计: 2, 街区导览: 1, 路线图: 1, 手绘: 1, 财务分析: 2, 用户访谈: 2, 路演辅导: 1 },
  {
    产品设计: 3,
    手绘: 2,
    用户访谈: 2,
    财务分析: 1,
    街区导览: 1,
    离线存储: 1,
    路线图: 1,
    路演辅导: 1,
    木工: 1,
    展架: 1,
  },
];

// 逐条比对虚构原稿，防止图表和弹窗同时标错“做过”或出处却通过。
const quotations = {
  林禾: ["我负责产品设计，做过街区导览。", "我做过路线图，参与了产品设计。", "我会手绘"],
  木槿: ["我会财务分析，也会用户访谈。", "我做过财务分析，参与了用户访谈。", "我会路演辅导"],
  乔然: ["我会手绘", "我做过木工，设计过展架。", "我会产品设计"],
  陆寻: ["我会用户访谈", "我做过离线存储，组织过用户访谈。", "我会产品设计"],
};

function verifyEvidence(cards, ev, skill) {
  const author = cards.find((c) => c.user_id === ev.person_id);
  const record = author.cite.find((f) => f.id === ev.fact_id);
  assert(record && record.text === ev.quote && ev.quote.includes(skill));
  const place = ["about", "projects", "offers"].indexOf(record.block);
  assert(place >= 0 && quotations[author.display_name][place] === ev.quote);
  const practice = place === 1 || (place === 0 && author.display_name === "林禾");
  assert(ev.kind === (practice ? "practice" : "statement"));
  assert(ev.source === "已发布画像 · " + ["关于我", "作品与案例", "能给"][place]);
}

function verifyChart({ owner, rows, cards }, index, chart) {
  const refs = rows[index + 2].actions.filter((a) => a.tool === "ui.show_skills");
  assert(refs.length === 1);
  const { args } = refs[0];
  assert(args.conversation_id === owner.conversationId && args.event_id === eventId);
  assert(chart.kind === args.kind && chart.kind === kinds[index] && chart.rows.length > 1);
  if (chart.kind !== "event") assert(args.person_id === cards[1].user_id);
  for (const p of chart.people) {
    assert(p.self === (p.id === owner.userId));
    assert(p.name === (p.self ? "你" : cards.find((c) => c.user_id === p.id).display_name));
  }
  const measured = Object.fromEntries(chart.rows.map(({ skill, count }) => [skill, count]));
  assert(
    chart.rows.length === Object.keys(counts[index]).length &&
      isDeepStrictEqual(measured, counts[index]),
  );
  assert(chart.rows.reduce((sum, row) => sum + row.evidence.length, 0) === [5, 10, 18][index]);
  for (const row of chart.rows) {
    const distinct = new Set();
    for (const ev of row.evidence) {
      verifyEvidence(cards, ev, row.skill);
      distinct.add(chart.kind === "event" ? ev.person_id : ev.person_id + ":" + ev.fact_id);
    }
    assert(row.count === distinct.size);
  }
}

function verify(payload) {
  const { owner, rows, prepared, cards, details } = payload;
  assert(owner.userId === accountFor("rich").id && owner.eventId === eventId);
  assert(Uuid.safeParse(owner.conversationId).success);
  assert(
    isDeepStrictEqual(
      cards.map((c) => c.display_name),
      ["林禾", "木槿", "乔然", "陆寻"],
    ),
  );
  assert(cards[0].user_id === owner.userId && cards[1].cite.some((f) => f.text === "天使投资人"));
  const planet = PlanetPeople.parse(prepared.planet);
  assert(
    planet.event_id === eventId && planet.visible && !planet.paused && planet.items.length === 3,
  );
  for (const p of planet.items)
    assert(
      !p.avatar &&
        cards.slice(1).some((c) => c.user_id === p.id && c.display_name === p.display_name),
    );
  verifyTurns(rows);
  const people = rows[1].actions.find((a) => a.tool === "ui.show_people").args.people;
  assert(people[0].id === cards[1].user_id && people.length === details.length);
  for (const [i, person] of people.entries()) verifyPerson(details[i], person, cards);
  const charts = payload.charts.map((value) => SkillChart.parse(value));
  assert(charts.length === 3);
  for (const [i, chart] of charts.entries()) verifyChart(payload, i, chart);
  return { owner, rows, planet, charts, details, people, pitch: verifySchedule(payload) };
}

export async function readAssistant(source) {
  const file = await realpath(source);
  const name = basename(file, ".json");
  assert(/^people-r3-assistant-[a-z0-9]{1,9}-approved$/u.test(name));
  const payload = await readSource(dirname(file), name);
  try {
    assertDisplayable(payload);
    return verify(payload);
  } catch (failure) {
    const where =
      failure.stack?.match(/(?:assistant-source|meeting-evidence)\.mjs:\d+/u)?.[0] ?? "";
    throw new Error("助手录制所需的虚构材料、五轮对话、图表或出处未通过核对 " + where);
  }
}
