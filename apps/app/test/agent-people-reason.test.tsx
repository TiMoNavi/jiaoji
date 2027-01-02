import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { agentItems } from "../components/flow/agent-view";
import type { Entry } from "../lib/agent";

vi.mock("../components/flow/upload-card", () => ({ UploadCard: () => null }));

const reason = "你想看无障碍路线，TA 画过坡度图";
const card: Entry = {
  kind: "ui",
  id: 1,
  directive: {
    directive_id: "batch",
    tool: "ui.show_people",
    args: {
      people: [
        {
          name: "溪桥",
          id: randomUUID(),
          recommendation_id: randomUUID(),
          tagline: "手绘地图",
          tags: [],
          reason,
        },
      ],
    },
  },
};
const reply: Entry = {
  kind: "ai",
  id: 2,
  text: "溪桥画过坡度图，能一起核对路线。",
  messageId: randomUUID(),
};
function first(...next: Entry[]) {
  const items = agentItems([card, ...next], undefined, {
    load: vi.fn(),
    say: vi.fn(),
    eventId: randomUUID(),
  });
  return renderToStaticMarkup(<>{items[0]!.node}</>);
}
it("有同轮助手回复就不重复理由，空白、错误和下一轮的答复不顶掉本轮解释", () => {
  expect(first(reply)).not.toContain(reason);
  expect(first({ ...reply, text: " " })).toContain(reason);
  expect(first({ kind: "error", id: 3, text: "暂时没有回答" })).toContain(reason);
  expect(first({ kind: "me", id: 4, text: "还有人吗？" }, reply)).toContain(reason);
  expect(first({ ...card, id: 5 }, reply)).toContain(reason);
});
