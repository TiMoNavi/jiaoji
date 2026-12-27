import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PersonBrief } from "@jiaoji/schema";
import {
  PeopleDirectiveView,
  type PeopleDirective,
} from "@jiaoji/feature-discovery/directive-view";

const eventId = randomUUID();
const person: PersonBrief = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  name: "溪桥",
  tagline: "绘制无障碍路线",
  tags: [],
  reason: "能帮你核对路面坡度。本人做过无障碍地图。",
};
function render(directive: PeopleDirective, allowIntroduce = true) {
  const load = vi.fn();
  const page = renderToStaticMarkup(
    <PeopleDirectiveView
      eventId={eventId}
      allowIntroduce={allowIntroduce}
      directive={directive}
      say={vi.fn()}
      load={load}
    />,
  );
  expect(load).not.toHaveBeenCalled();
  return page;
}

it("仅回顾时忽略历史介绍草稿，不提供新的介绍操作", () => {
  const detail = render(
    {
      directive_id: "paper",
      tool: "ui.open_person",
      args: { person, intro_draft: { draft_id: randomUUID(), note: "不应重现的介绍稿" } },
    },
    false,
  );
  expect(detail).not.toContain("发送介绍请求");
  expect(detail).not.toContain("不应重现的介绍稿");
});
