import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { SkillChart, SkillEvidence } from "@jiaoji/schema";
import { PeopleDirectiveView } from "@jiaoji/feature-discovery/directive-view";
import {
  EvidenceList,
  evidenceStatus,
  SkillChartView,
} from "../../../packages/features/discovery/src/skill-chart";

const me = { id: randomUUID(), name: "你", self: true };
const peer = { id: randomUUID(), name: "新叶", self: false };
const skill = "室内定位";
const done: SkillEvidence = {
  person_id: peer.id,
  fact_id: "one",
  kind: "practice",
  quote: "我负责室内定位",
  source: "已发布画像 · 经历",
};
const claim: SkillEvidence = {
  person_id: peer.id,
  fact_id: "two",
  kind: "statement",
  quote: "我会室内定位",
  source: "已发布画像 · 关于我",
};
const row = { skill, count: 2, evidence: [done, claim] };

function render(data: SkillChart) {
  return renderToStaticMarkup(<SkillChartView data={data} open={vi.fn()} />);
}

it("单人图每个事实一格，区分做过和自述，原话只在点开后显示", () => {
  const html = render({ kind: "person", people: [peer], rows: [row] });
  expect(html).toContain("新叶会什么，依据有几条");
  expect(html).toContain("2 条");
  expect(html).toContain("一格一条");
  expect(html).toContain('aria-haspopup="dialog"');
  expect(html).toContain("室内定位");
  expect(html).toContain("做过的事 1 条，本人自述 1 条");
  expect(html.match(/data-fact="practice"/g)).toHaveLength(2);
  expect(html.match(/data-fact="statement"/g)).toHaveLength(2);
  expect(html).not.toContain(done.quote);
  expect(html).not.toContain(peer.id);
});

it("关闭原话立即生效，网络仍在等待、重新打开同一行也不沿用旧选择", () => {
  const data: SkillChart = { kind: "person", people: [peer], rows: [row] };
  const selection = { skill };
  const reading = { data, selection };
  expect(evidenceStatus(reading, selection).selected).toBe(row);
  expect(evidenceStatus(reading)).toEqual({});
  const reopened = { skill };
  expect(evidenceStatus(reading, reopened)).toEqual({ pending: true });
  expect(
    evidenceStatus({ data: { ...data, rows: [] }, selection: reopened }, reopened),
  ).toMatchObject({ missing: true });
});

it("对照左边自己，右边对方，空白能力只写没写", () => {
  const html = render({ kind: "pair", people: [me, peer], rows: [row] });
  expect(html).toContain("<span>你</span><span>能力</span><span>新叶</span>");
  expect(html).toContain(">没写</span><b>室内定位</b>");
  expect(html).not.toMatch(/不会|得分|总分|排名/u);
});

it("全场一人多条仍只计一次，同名成员分别列出个人原话和栏目，不能从这里申请", () => {
  const another = { ...peer, id: randomUUID() };
  const rows = [{ ...row, evidence: [done, claim, { ...done, person_id: another.id }] }];
  const people = [peer, another];
  const html = render({ kind: "event", people, rows });
  expect(html).toContain("2 人");
  expect(html).toContain("最多展示 60 项，点开看原话和出处");
  expect(html).not.toMatch(/新叶|已发布画像/u);
  const panel = renderToStaticMarkup(<EvidenceList row={rows[0]!} people={people} />);
  expect(panel.match(/<li>/g)).toHaveLength(2);
  expect(panel.match(/<blockquote>/g)).toHaveLength(3);
  for (const item of [done, claim]) {
    expect(panel).toContain(item.quote);
    expect(panel).toContain(item.source);
  }
  expect(panel).not.toContain(another.id);
  expect(panel).not.toMatch(/<button|<a |申请/u);
});

it("图表必须有活动、会话和当前身份，旧对话引用不展示", () => {
  const event_id = randomUUID(),
    conversation_id = randomUUID();
  const args = { kind: "event" as const, event_id, conversation_id };
  const view = (eventId: string, conversationId: string, userId?: string) =>
    renderToStaticMarkup(
      <PeopleDirectiveView
        eventId={eventId}
        conversationId={conversationId}
        userId={userId}
        directive={{ tool: "ui.show_skills", directive_id: "chart", args }}
        say={vi.fn()}
        load={vi.fn()}
      />,
    );
  expect(view(event_id, conversation_id, me.id)).toContain("正在核对");
  expect(view(randomUUID(), conversation_id, me.id)).toBe("");
  expect(view(event_id, randomUUID(), me.id)).toBe("");
  expect(view(event_id, conversation_id)).toBe("");
});
