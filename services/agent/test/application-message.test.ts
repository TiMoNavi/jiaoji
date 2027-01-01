import { expect, it } from "vitest";
import { problemInMessage } from "../src/drafts/message";
import { accept, readVerdict } from "../src/verdict";

const mine = "我画了12条路线";
const theirs = "我做过路线标注";

// 参与说成负责、想做说成做过这类改变意思的说法，由核对助手判断，见 tools/eval-voice/traps.ts。
it.each([
  "我画了12条路线，正愁怎么标才清楚。你一般先标哪儿？",
  "你做过路线标注？太巧了，我正卡在这一步。",
  "嗨，我手上有12条路线，想听听你踩过哪些坑。",
])("口语、语气和没逐句照抄都不算问题 %s", (message) => {
  expect(problemInMessage({ message, mine, theirs })).toBeUndefined();
});

it.each([
  ["多出来的数字", "我画了30条路线，想看看你的。"],
  ["联系方式", "我画了路线，加我微信 map_demo 细聊。"],
  ["链接", "我画了路线，看 https://example.invalid/a 。"],
  ["换行", "我画了路线。\n想和你聊聊。"],
])("程序能确定的错一律拦下 %s", (_name, message) => {
  expect(problemInMessage({ message, mine, theirs })).toBeTruthy();
});

it("核对结论只认两种格式，指不出错在哪几个字就保留原文", () => {
  expect(readVerdict({ ok: true })).toEqual({ ok: true });
  const verdict = readVerdict({ ok: false, wrong: "独立完成", reply: " 参与过 " });
  expect(verdict).toEqual({ ok: false, wrong: "独立完成", reply: "参与过" });
  expect(accept(verdict, "我独立完成了手环")).toBe(false);
  expect(accept(verdict, "我参与了手环")).toBe(true);
  expect(accept(verdict, "我参与了手环", "数字不对")).toBe(false);
  for (const raw of [null, [], {}, { ok: "true" }, { ok: false }, { ok: false, reply: " " }])
    expect(() => readVerdict(raw)).toThrow();
});
