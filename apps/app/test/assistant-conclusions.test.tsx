import { createHash, randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { SkillChart } from "@jiaoji/schema";
import {
  matchesConclusion,
  ReviewedChart,
} from "../../../packages/features/discovery/src/skill-chart";
import { agentItems } from "../components/flow/agent-view";
import type { Entry } from "../lib/agent";

vi.mock("../components/flow/upload-card", () => ({ UploadCard: () => null }));

const peer = { name: "云桥", self: false, id: randomUUID() };
const evidence = [
  {
    person_id: peer.id,
    fact_id: "one",
    quote: "我做过灯光",
    kind: "practice" as const,
    source: "我的项目",
  },
];
const data: SkillChart = {
  kind: "person",
  people: [peer],
  rows: [{ skill: "灯光", count: 1, evidence }],
};
const salt = randomUUID();
const stamp =
  salt +
  "." +
  createHash("sha256")
    .update(salt + JSON.stringify(data))
    .digest("hex");
const conclusion = "TA做过灯光。";

it("读到的图与本轮回答的依据相同时才显示结论，正文、身份和批次任何一项变化都不沿用", async () => {
  expect(await matchesConclusion(data, stamp)).toBe(true);
  const changed = {
    ...data,
    rows: [{ ...data.rows[0]!, evidence: [{ ...evidence[0]!, quote: "我参与过灯光" }] }],
  };
  expect(await matchesConclusion(changed, stamp)).toBe(false);
  expect(await matchesConclusion({ ...data, people: [{ ...peer, name: "另一个人" }] }, stamp)).toBe(
    false,
  );
  expect(await matchesConclusion(data, stamp.replace(salt, randomUUID()))).toBe(false);
  expect(await matchesConclusion(data, randomUUID())).toBe(false);
});

it("原话和图表权限一并复核，收起时没有独立的结论", () => {
  const current = { data, selection: {} };
  const view = (reading: typeof current | null | undefined, valid: boolean) =>
    renderToStaticMarkup(
      <ReviewedChart
        reading={reading}
        active={undefined}
        current={valid}
        open={vi.fn()}
        close={vi.fn()}
        retry={vi.fn()}
        conclusion={conclusion}
      />,
    );
  expect(view(current, true)).toContain(conclusion);
  expect(view(current, false)).not.toContain(conclusion);
  expect(view(current, false)).toContain("重新提问");
  for (const value of [null, undefined]) {
    const html = view(value, false);
    expect(html).not.toMatch(/灯光|云桥/u);
    expect(html).toContain("核对");
  }
});

it("图表对应的回答只有一处，换场、换轮、加载中都看不到旧正文", () => {
  const eventId = randomUUID(),
    conversationId = randomUUID();
  const args = {
    kind: "person" as const,
    person_id: peer.id,
    event_id: eventId,
    conversation_id: conversationId,
  };
  const directive = { tool: "ui.show_skills" as const, directive_id: stamp, args };
  const chart: Entry = { kind: "ui", id: 1, directive };
  const answer: Entry = { kind: "ai", id: 3, text: conclusion, messageId: randomUUID() };
  const context = { load: vi.fn(), say: vi.fn(), eventId, conversationId, userId: randomUUID() };
  const items = agentItems([chart, answer], undefined, context);
  expect(items).toHaveLength(1);
  const html = renderToStaticMarkup(<>{items[0]!.node}</>);
  expect(html).toContain("正在核对");
  expect(html).not.toContain(conclusion);
  const stale = agentItems([chart, answer], undefined, { ...context, eventId: randomUUID() });
  expect(renderToStaticMarkup(<>{stale[0]!.node}</>)).toBe("");
  const next: Entry = { id: 2, kind: "me", text: "下个环节几点？" };
  expect(agentItems([chart, next, answer], undefined, context)).toHaveLength(3);
});

it("新旧进度都用活动里的说法，失败时给出下一步，不显示工具名或重复摘要", () => {
  function view(summary: string, status: "success" | "error" | "running") {
    const entry: Entry = {
      kind: "tool",
      id: 1,
      callId: "one",
      tool: "activity.schedule",
      summary,
      status,
    };
    const [item] = agentItems([entry]);
    return renderToStaticMarkup(<>{item!.node}</>);
  }
  expect(view("工具已完成", "success")).not.toMatch(/工具已完成|activity\.schedule/u);
  expect(view("查了日程", "success")).toContain(">查了日程</code>");
  expect(view("正在查日程", "running")).toContain(">正在查日程</code>");
  expect(view("工具调用失败", "error")).toContain("稍后重试");
});
