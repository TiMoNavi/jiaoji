import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { FindPlanet } from "../components/flow/find-planet";
import { SearchGlobe } from "@jiaoji/feature-event/people-orb";
import {
  findEntry,
  recentPeople,
  openingLine,
  previousCards,
} from "../components/flow/find-search";
import { viewportSpace } from "../components/flow/find-keyboard";
import type { PersonBrief } from "@jiaoji/schema";
import type { Entry } from "../lib/agent";

const uuid = randomUUID(),
  event = randomUUID();
it("刷卡只交接明确的同场星球入口，不能从旧对话或活动问答自动发起找人", () => {
  const base = "event=" + event + "&via=discover&transfer=" + uuid;
  expect(findEntry(new URLSearchParams(base))).toEqual({ discover: true, transfer: uuid });
  for (const query of [
    base + "&mode=activity",
    base + "&transfer=" + uuid,
    base + "&event=" + event,
    base.replace("discover", "team"),
    "transfer=" + uuid,
  ]) {
    expect(findEntry(new URLSearchParams(query)).transfer).toBeNull();
  }
});
it("无本场已核验卡片时星球只用匿名光点，不把活动名单当推荐", () => {
  const html = renderToStaticMarkup(<SearchGlobe names={[]} onSelect={vi.fn()} />);
  expect(html).toContain('class="ev-orb-core"');
  expect(html).toContain('class="ev-orb-dot"');
  expect(html).not.toMatch(/<img|<button/);
  expect(openingLine(false)).toContain("我帮你找人");
  expect(openingLine(true)).toContain("接着帮你找");
});
it("只接回这一轮能复看的推荐卡，排除旧批次、普通浏览和重名编号", () => {
  const card = {
    id: randomUUID(),
    name: "青桥",
    tagline: "景观设计",
    tags: [],
    recommendation_id: randomUUID(),
  };
  function row(id: number, people: PersonBrief[]): Entry {
    return {
      id,
      kind: "ui",
      directive: { directive_id: String(id), tool: "ui.show_people", args: { people } },
    };
  }
  const before = { ...card, id: randomUUID(), name: "木川" };
  const rows = [
    row(1, [before]),
    row(2, [
      card,
      card,
      { ...before, recommendation_id: undefined },
      { ...before, name: "微博:bridge" },
    ]),
  ];
  expect(recentPeople([...rows, row(3, [])])).toEqual([]);
  const selected = recentPeople(rows);
  expect(selected).toEqual([card]);
  const html = renderToStaticMarkup(
    <SearchGlobe names={selected.map((p) => p.name)} onSelect={vi.fn()} />,
  );
  expect(html).toContain("青桥");
  expect(html).not.toMatch(/木川|景观设计/);
});
it("软键盘压缩和视口上移时，容器从实际可见处开始，不把输入框留到键盘下", () => {
  expect(viewportSpace(70, 438, 0)).toEqual({ height: 368, inset: 0 });
  expect(viewportSpace(70, 383, 128)).toEqual({ height: 441, inset: 58 });
  expect(viewportSpace(0, 844, 0)).toEqual({ height: 844, inset: 0 });
});
it("切回标签页需要重新授权，返回路径只复用同人同场同一次交接", () => {
  const user = randomUUID();
  const back = "/discover?event=" + event + "&via=team";
  const saved = { eventId: event, userId: user, transfer: uuid, back };
  expect(previousCards(saved, user, event, uuid)).toBe(back);
  expect(previousCards(saved, randomUUID(), event, uuid)).toBeUndefined();
  expect(previousCards(saved, user, randomUUID(), uuid)).toBeUndefined();
  expect(previousCards(saved, user, event, randomUUID())).toBeUndefined();
  expect(previousCards(saved, user, event, null)).toBeUndefined();
});
function planetOpening(previous: boolean) {
  const load = vi.fn();
  const home = {
    poster: { title: "纸桥漫游会" },
    event_id: event,
    ended: false,
    as_of: "2026-12-14T01:00:00Z",
    current_phase: "meet",
    phase_gap: false,
    phases: [{ id: "meet", label: "交流", goal: "认识做过相似项目的人" }],
    recommend: {
      title: "帮我找人",
      goal: "认识做过相似项目的人",
      state: "available",
      via: "talk",
      action: "talk",
      return_to: null,
    } as const,
    slots: [],
  };
  const html = renderToStaticMarkup(
    <FindPlanet
      home={home}
      other={null}
      back={"/discover?event=" + event}
      onAsk={vi.fn()}
      onHistory={vi.fn()}
      previous={previous}
      leaving={false}
      question=""
      retry={false}
      people={[]}
      load={load}
    />,
  );
  expect(load).not.toHaveBeenCalled();
  return html;
}

it("星球第一页先展示完整招呼、示例和本场时段，未操作不申请详情", () => {
  const html = planetOpening(false);
  expect(html).toContain(openingLine(false));
  expect(html).toContain("回到刷卡片");
  expect(html).toContain("比如：会做供电的人");
  expect(html).toContain("能一起路演的人");
  expect(html).toContain("懂外壳结构的人");
  expect(html).toContain("纸桥漫游会");
  expect(html).toContain("认识做过相似项目的人");
  expect(html).not.toMatch(/继续对话|为队伍找人|<dialog/);
  const resumed = planetOpening(true);
  expect(resumed).toContain(openingLine(true));
  expect(resumed).toContain("继续对话");
});
