import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { FindPlanet } from "../components/flow/find-planet";
import { SearchGlobe } from "@jiaoji/feature-event/people-orb";
import { findEntry, openingLine, previousCards } from "../components/flow/find-search";
import { viewportSpace } from "../components/flow/find-keyboard";
import type { PlanetPeople } from "@jiaoji/schema";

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
const first = {
  id: randomUUID(),
  display_name: "青桥",
  recommendation_id: randomUUID(),
  avatar: { src: "/api/avatars/qingqiao?v=121", alt: "" },
};
const visible: PlanetPeople = { event_id: event, visible: true, paused: false, items: [first] };

it("核验期间直接显示星球轮廓和招呼，不出现姓名、状态文字或可发送的入口", () => {
  const html = renderToStaticMarkup(<FindPlanet />);
  expect(html).toContain('class="ev-orb-core"');
  expect(html).toContain(openingLine(false));
  expect(html).toContain('data-ready="false"');
  expect(html).not.toMatch(/ev-orb-dot|find-star|青桥|加载|正在核对/);
  expect(html.match(/<(?:button|input)\b[^>]+disabled/g)).toHaveLength(5);
});

it("只有名单未开放才用匿名光点，并说明原因，真空名单保留招呼", () => {
  const hidden = { ...visible, visible: false, items: [] };
  const html = renderToStaticMarkup(<FindPlanet roster={hidden} onAsk={vi.fn()} />);
  expect(html.match(/class="ev-orb-dot"/g)).toHaveLength(24);
  expect(html).toContain("主办方未向你开放本场名单");
  expect(html).not.toMatch(/find-star|青桥/);
  const empty = planetOpening(false);
  expect(empty).toContain("暂时没有适合展示的成员");
  expect(empty).not.toMatch(/ev-orb-dot/);
  expect(openingLine(true)).toContain("接着帮你找");
});

it("头像和姓名同在可键盘操作的按钮上，默认名单不混入其他活动的照片", () => {
  const src = "/api/profiles/qingqiao/media/" + randomUUID() + "?event_id=";
  const shown = [
    first,
    ...[src + event, src + uuid, "https://example.invalid/private"].map((url) => ({
      ...first,
      id: randomUUID(),
      recommendation_id: randomUUID(),
      avatar: { src: url, alt: "" },
    })),
  ];
  const html = renderToStaticMarkup(
    <SearchGlobe eventId={event} people={shown} onSelect={vi.fn()} />,
  );
  expect(html.match(/aria-label="查看青桥的主页"/g)).toHaveLength(4);
  expect(html).toContain(first.avatar.src);
  expect(html).toContain(src + event);
  expect(html).not.toContain(src + uuid);
  expect(html).not.toContain("example.invalid");
  expect(html).not.toContain("ev-orb-dot");
});

it("权限不通过，星球留在页面并提示下一步，不显示输入框或示例", () => {
  const html = renderToStaticMarkup(<FindPlanet notice={<button>重新进入活动</button>} />);
  expect(html).toContain("ev-orb-core");
  expect(html).toContain("重新进入活动");
  expect(html).not.toMatch(/<input|find-star|find-prompts|发送/);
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
function planetOpening(previous: boolean, activity = false) {
  const load = vi.fn();
  const home = {
    poster: { title: "纸桥漫游会" },
    event_id: event,
    ended: false,
    as_of: "2026-12-14T01:00:00Z",
    current_phase: "meet",
    assistants: { people: true, activity },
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
      back={"/discover?event=" + event}
      onAsk={vi.fn()}
      onHistory={vi.fn()}
      previous={previous}
      leaving={false}
      question=""
      retry={false}
      roster={{ event_id: event, visible: true, paused: false, items: [] }}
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

it("开通活动问答的星球和找人共用输入框，未开日程板块时不放日程示例", () => {
  const open = planetOpening(false, true);
  expect(open).toContain(openingLine(false, true));
  expect(open).toContain("问活动，或说说想找谁");
  expect(open).not.toContain("下个环节几点");
  expect(open.match(/<input /g)).toHaveLength(1);
  expect(planetOpening(false)).not.toContain("可以问我活动安排");
});
