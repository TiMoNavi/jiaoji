import { expect, it, vi } from "vitest";
import { ApplicationTopics } from "@jiaoji/schema";
import { applicationFacts } from "../src/discovery/application";
import { fact, needs } from "./fixtures/evidence-input";
import { recorded } from "./fixtures/recorded";

const map = "想找人画路线图";
const album = "想找人修复唱片";
const drawing = "我画过路线图";
const restoring = "我修复过唱片";

function requests(...lines: string[]) {
  const rank = lines.flatMap((line) => needs(line).rank);
  return { rank, cite: [...rank], hasPrivate: false };
}

function setup(reverse = false) {
  const { s, policy } = recorded();
  const asking = reverse ? s.other : s.me;
  const helping = reverse ? s.me : s.other;
  asking.rank = asking.cite = [fact("我在设计社区导览路线图"), fact("我在整理街区的唱片")];
  helping.rank = helping.cite = [fact(drawing), fact(restoring)];
  const wanted = requests(map, album);
  s.needs.clear();
  s.needs.set(asking.user_id, wanted);
  const read = () =>
    applicationFacts(
      { ...policy, reviewExposure: vi.fn(async () => new Set([s.target])) },
      { user_id: s.actor, target_id: s.target, event_id: s.eventId, origin: "profile" },
    );
  return { read, s, asking, helping, wanted };
}

it.each([false, true])("两条独立需要同属一方，换序也保留原话和编号。反向 %s", async (reverse) => {
  const { read, wanted, helping } = setup(reverse);
  const { topics, mine, theirs } = await read();
  const owner = reverse ? "theirs" : "mine";
  const other = reverse ? "mine" : "theirs";
  expect(ApplicationTopics.parse(topics).items).toHaveLength(3);
  const active = topics.items.filter((item) => item.need_by === owner);
  expect(active).toHaveLength(2);
  expect(active.find((item) => item[owner] === map)?.[other]).toBe(drawing);
  expect(active.find((item) => item[owner] === album)?.[other]).toBe(restoring);
  expect(topics.automatic).toBe(reverse ? null : active[0]!.id);
  const context = reverse ? theirs : mine;
  expect(context[active.findIndex((item) => item[owner] === map)]).toContain("路线图");
  expect(context[active.findIndex((item) => item[owner] === album)]).toContain("唱片");
  wanted.rank.reverse();
  helping.rank.reverse();
  const next = await read();
  expect(next.topics).toEqual(topics);
});

it("同一主题不因措辞和方向重复，其他需求仍可进入，最多两项加认识选项", async () => {
  const { s, read, asking, helping } = setup();
  s.needs.set(asking.user_id, requests(map, "我也想找人画路线图", album));
  s.needs.set(helping.user_id, requests(map));
  asking.rank.push(fact(drawing));
  const { items, automatic } = (await read()).topics;
  expect(items).toHaveLength(3);
  expect(
    items.filter((item) => item.need_by !== undefined && item.label.includes("路线图")),
  ).toHaveLength(1);
  expect(items.some((item) => item.mine === album && item.theirs === restoring)).toBe(true);
  expect(items.find((item) => item.id === automatic)?.need_by).toBe("mine");
  expect(items.filter((item) => item.need_by === undefined)).toHaveLength(1);
});

it("对方有两个匹配时仍给本人的需要留一个位置，另一项来自剩余资料", async () => {
  const { s, read, asking, helping } = setup();
  s.needs.set(asking.user_id, requests("想找人调试室内定位"));
  s.needs.set(helping.user_id, requests(map, album));
  helping.rank.push(fact("我调试过室内定位"));
  asking.rank.push(fact(drawing), fact(restoring));
  const { items, automatic } = (await read()).topics;
  expect(items).toHaveLength(3);
  expect(items[0]).toMatchObject({ need_by: "mine", id: automatic, theirs: "我调试过室内定位" });
  expect(items[1]?.need_by).toBe("theirs");
  expect(items[2]?.need_by).toBeUndefined();
});

it("选题后失去一条原话的授权，只能按新版本选择其余话题", async () => {
  const { read, helping } = setup();
  const first = await read();
  const selected = first.topics.items.find((item) => item.mine === map)!;
  helping.cite = helping.cite.filter((item) => item.text !== drawing);
  const next = await read();
  expect(next.revision).not.toBe(first.revision);
  expect(next.topics.items.some((item) => item.id === selected.id)).toBe(false);
  expect(next.topics.items[0]).toMatchObject({ mine: album, theirs: restoring });
  expect(next.topics.automatic).toBe(next.topics.items[0]?.id);
  expect(next.theirs).not.toContain(drawing);
});

it("两条需要可共享同一条自述，仍与各自的实作原话分别对应", async () => {
  const { read, asking } = setup();
  asking.rank = asking.cite = [fact("我在为社区展览整理素材")];
  const { mine, topics } = await read();
  expect(topics.items).toHaveLength(3);
  expect(mine).toEqual(["我在为社区展览整理素材", "我在为社区展览整理素材"]);
});

it.each([true, false])("双方相同需要只留本人一项，即使各自依据的详略不同 %s", async (reverse) => {
  const { s, read, asking, helping } = setup(reverse);
  s.needs.set(asking.user_id, requests("我想找人画社区路线图。"));
  s.needs.set(helping.user_id, requests("想找人画社区路线图"));
  asking.rank = asking.cite = [fact("我画过社区路线图")];
  helping.rank = helping.cite = [fact(drawing)];
  const { topics } = await read();
  expect(topics.items).toHaveLength(2);
  expect(topics.items[0]).toMatchObject({ need_by: "mine", id: topics.automatic });
});

it("长前缀相同但任务不同的需要保留两条，标签展示各自的对象", async () => {
  const { s, read, asking } = setup();
  const prefix = "想找人在这次大家共同准备的社区开放日现场帮我";
  s.needs.set(asking.user_id, requests(prefix + "画路线图", prefix + "修复唱片"));
  const { items } = (await read()).topics;
  const labels = items.map((item) => item.label);
  expect(labels).toHaveLength(3);
  expect(labels.some((text) => text.endsWith("路线图"))).toBe(true);
  expect(labels.some((text) => text.endsWith("唱片"))).toBe(true);
});
