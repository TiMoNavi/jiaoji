import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { cardText } from "../src/discover/card-data";
import { scopedRequests, readRequests } from "../src/discover/mail";
const api = vi.hoisted(() => vi.fn());
vi.mock("@jiaoji/api-client", () => ({ api }));
import { discoverLink, parseRoute, searchPath } from "../src/discover/route";
import { advance, initialDeck, restore, swipeSide } from "../src/discover/deck-state";
const event = randomUUID();
const team = randomUUID();
const activity = randomUUID();

describe("刷卡和星球往返", () => {
  it("筛选仅传入状态开关，保留队伍缺口和方向，不把问题或名字写进链接", () => {
    for (const entry of [
      "via=discover&direction=interest",
      "via=team&activity=" + activity + "&team=" + team + "&gap=0",
    ]) {
      const search = "event=" + event + "&" + entry + "&checked_in=1&unteamed=1";
      const route = parseRoute(search + "&name=木桥")!;
      expect(discoverLink(route)).toBe("/discover?" + search);
      expect(searchPath(route)).toMatch(/(?:gap=0|direction=interest)&checked_in=1&unteamed=1$/);
    }
  });
  it.each(["checked_in=true", "unteamed=2", "checked_in=1&checked_in=1", "via=history&unteamed=1"])(
    "不接受异常筛选参数 %s",
    (filter) => {
      expect(parseRoute("event=" + event + "&" + filter)).toBeNull();
    },
  );
});

it("只认横向滑动，短触、竖向滚动和轻颤都不发请求", () => {
  expect(swipeSide(96, 27, 400)).toBe("want");
  expect(swipeSide(-45, -5, 54)).toBe("skip");
  expect(swipeSide(97, 148, 100)).toBeUndefined();
  expect(swipeSide(36, 9, 28)).toBeUndefined();
  expect(swipeSide(65, 4, 200)).toBeUndefined();
});

it("三次连续跳过提示一次，撤回不重复提示，仅上次动作可撤回", () => {
  let deck = advance(initialDeck, "A", "skip");
  deck = advance(deck, "B", "skip");
  expect(deck.nudge).toBe(false);
  deck = advance(deck, "C", "skip");
  expect(deck.nudge).toBe(true);
  expect(restore(deck, "B")).toBe(deck);
  deck = restore(deck, "C");
  expect(deck.seen).toEqual(["A", "B"]);
  expect(deck.skips).toBe(2);
  expect(advance(deck, "C", "skip").nudge).toBe(false);
});

it("只有跳过可以撤回，申请已发出或同意后不允许本地还原旧卡", () => {
  const skipped = advance(initialDeck, "A", "skip");
  const requested = advance(skipped, "B", "want");
  expect(requested.skips).toBe(0);
  expect(advance(requested, "B", "want")).toBe(requested);
  expect(restore(requested, "B")).toBe(requested);
  const deferred = advance(skipped, "B", "defer");
  expect(restore(deferred, "B").seen).toEqual(["A"]);
  expect(restore(deferred, "B").skips).toBe(1);
});

it("来信只取本场请求号，缺省、串场、撤下、重复编号均不可代替本人确认", async () => {
  const grant = { event_id: event, requesterId: randomUUID(), status: "pending", id: randomUUID() };
  const outgoing = { event_id: event, targetId: randomUUID(), status: "pending", id: randomUUID() };
  const friend = randomUUID();
  api.mockResolvedValueOnce({ incoming: [grant], outgoing: [outgoing], connected: [friend] });
  const scopes = await readRequests(event, new AbortController().signal);
  expect(api).toHaveBeenCalledWith(
    "/contacts/requests?event_id=" + event + "&include_friends=1",
    "GET",
    undefined,
    expect.any(AbortSignal),
  );
  expect(scopes.connected.has(friend)).toBe(true);
  expect(scopes.incoming.get(grant.requesterId)).toBe(grant.id);
  expect(scopes.outgoing.get(outgoing.targetId)).toBe(outgoing.id);
  for (const row of [
    { event_id: team },
    { id: outgoing.id },
    { status: "cancelled" },
    { requesterId: undefined },
  ]) {
    expect(() =>
      scopedRequests(
        { incoming: [{ ...grant, ...row }], outgoing: [outgoing], connected: [friend] },
        event,
      ),
    ).toThrow();
  }
});

it("仅从本场授权的卡面选取事实，联系方式、社交链接和活动结束后的需要都不显示", () => {
  const person = {
    id: randomUUID(),
    display_name: "河岸",
    kind: "help" as const,
    reason: "你可以向 TA 请教",
    recommendation_id: randomUUID(),
  };
  const card = {
    tagline: "我搭纸桥",
    identity: ["纸艺爱好者"],
    work: ["纸桥模型", "https://example.invalid/folio", "GitHub: blue-paper"],
    offers: ["提供场地", "test@example.invalid", "小红书号：paper"],
    needs: ["改进传感器"],
  };
  expect(cardText(person, card).fields).toMatchObject({
    identity: ["纸艺爱好者"],
    work: ["纸桥模型"],
    offers: ["提供场地"],
    needs: ["改进传感器"],
  });
  expect(cardText({ ...person, kind: "review" }, card).fields.needs).toEqual([]);
  expect(cardText(person).fields.needs).toEqual([]);
});
it("明确标记已认识仅作为本场反馈，打断连跳且不能当作普通跳过撤回", () => {
  const before = advance(initialDeck, "A", "skip");
  const marked = advance(before, "B", "known");
  expect(marked.seen).toEqual(["A", "B"]);
  expect(marked.skips).toBe(0);
  expect(restore(marked, "B")).toBe(marked);
});

it("新增的标签、兴趣、词块、时间线、数字和口径也先过滤联系信息", () => {
  const info = cardText(
    {
      id: randomUUID(),
      display_name: "河岸",
      recommendation_id: randomUUID(),
      kind: "help",
      reason: "去私聊 me@example.test",
    },
    {
      tagline: "",
      identity: [],
      work: [],
      needs: [],
      offers: [],
      tags: ["绘画", "社交账号：bad"],
      interests: [{ title: "散步", detail: "小红书号：bad" }],
      strengths: ["摄影", "微信: bad"],
      timeline: [
        { title: "地图", location: "@bad", period: "2025 年", detail: "https://bad.test" },
      ],
      stats: [{ value: "42", label: "公里", basis: "关注微博：bad" }],
    },
  );
  expect(info.reason).toBe("");
  expect(info.fields.tags).toEqual(["绘画"]);
  expect(info.fields.strengths).toEqual(["摄影"]);
  expect(info.fields.interests?.[0]?.title).toBe("散步");
  expect(info.fields.timeline?.[0]?.period).toBe("2025 年");
  expect(info.fields.stats).toEqual([]);
  expect(JSON.stringify(info)).not.toMatch(/bad|example/);
});
