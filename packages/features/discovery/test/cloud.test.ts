import { randomUUID } from "node:crypto";
import { api } from "@jiaoji/api-client";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { beforeEach, expect, it, vi } from "vitest";
import { askAboutCard, asksForPeople, cloudExamples } from "../src/discover/cloud-question";

vi.mock("@jiaoji/api-client", async (original) => ({ ...(await original()), api: vi.fn() }));
const request = vi.mocked(api);
const event = randomUUID();
const person: DiscoveryPerson = {
  id: randomUUID(),
  display_name: "乔木",
  recommendation_id: randomUUID(),
  reason: "你们都喜欢手绘地图",
  kind: "interest",
};
beforeEach(() => {
  request.mockReset();
});

it.each([
  "有没有会供电的人",
  "帮我找个能一起路演的队友",
  "我想认识懂工业设计的人",
  "推荐几位会写代码的",
  "还有谁跟乔木一样懂室内定位？",
  "谁 会 焊 接",
  "我在找能做调试的人",
])("问全场时带原话进星球，%s", (question) => {
  expect(asksForPeople(question, person.display_name)).toBe(true);
});

it.each([
  ...cloudExamples,
  "乔木有没有做过供电？",
  "TA 能帮我找电路的问题吗",
  "为什么推荐给我这个人？",
  "他想找什么样的队友",
  "这位做过什么项目？",
])("追问当前人，%s", (question) => {
  expect(asksForPeople(question, person.display_name)).toBe(false);
  expect(asksForPeople(question)).toBe(true);
});

it("只提交当前人编号和问题，不传原卡、本人资料、开场白或联系方式", async () => {
  const controller = new AbortController();
  const question = "适合跟我组队吗";
  const response = { grounded: true, answer: "TA 画过地图。" };
  request.mockResolvedValueOnce(response);
  await expect(askAboutCard(event, person, question, controller.signal)).resolves.toEqual(response);
  expect(request).toHaveBeenCalledWith(
    "/match/events/" + event + "/recommendations/" + person.recommendation_id + "/question",
    "POST",
    { ids: [person.id], question },
    expect.any(AbortSignal),
  );
  const signal = request.mock.calls[0]![3]!;
  expect(signal.aborted).toBe(false);
  controller.abort();
  expect(signal.aborted).toBe(true);
});

it.each([
  { answer: " ", grounded: false },
  { answer: "没有标注是否通过核对" },
  { answer: "邮件", grounded: true, contact: "样例" },
])("缺少可显示结果时拒绝原样展示返回资料，%o", async (response) => {
  request.mockResolvedValueOnce(response);
  await expect(
    askAboutCard(event, person, "适合组队吗", new AbortController().signal),
  ).rejects.toThrow(/有变化/);
});

it("只把单人回答开头的匿名序号换成代称，原文和正文中的排名不受影响", async () => {
  const ask = () => askAboutCard(event, person, "做过什么", new AbortController().signal);
  const answer = "第1位在比赛中拿到第1位。";
  request.mockResolvedValueOnce({ grounded: true, answer });
  expect((await ask()).answer).toBe("TA 在比赛中拿到第1位。");
  request.mockResolvedValueOnce({ grounded: false, answer });
  expect((await ask()).answer).toBe(answer);
});
