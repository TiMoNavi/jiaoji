import { randomUUID } from "node:crypto";
import { api } from "@jiaoji/api-client";
import type { ActivityList, DiscoveryPerson } from "@jiaoji/schema";
import { describe, expect, it, vi } from "vitest";
import { cardTitle, directions, availableTeams, chooseTeam } from "../src/discover/choices";
import { parseRoute, discoverLink, profileLink, searchPath } from "../src/discover/route";
import { saveNeed, stopNeed, initialNeed, activeNeeds } from "../src/discover/needs";
import { detailFor, reactTo, validatedFeed } from "../src/discover/requests";

vi.mock("@jiaoji/api-client", async (original) => ({ ...(await original()), api: vi.fn() }));
const request = vi.mocked(api);
const event = randomUUID();
const activity = randomUUID();
const team = randomUUID();
const need = randomUUID();
const endpoint = "/match/events/" + event;
const from = (query = "") => parseRoute("event=" + event + query)!;
const person: DiscoveryPerson = {
  id: randomUUID(),
  display_name: "林禾",
  recommendation_id: randomUUID(),
  reason: "对方写道「为纸桥录过慢动作」",
  kind: "help",
};
const row = {
  id: need,
  version: 4,
  visibility: "recommendation_only" as const,
  text: "纸桥拍摄",
  status: "active" as const,
  expires_at: null,
  category: null,
};

describe("入口只保留方向编号，发布后重新核对同一场", () => {
  it("发现筛选与聊天回跳不会携带搜索原文", () => {
    const route = from("&direction=" + need + "&kind=person&private=秘密");
    expect(profileLink(route)).toBe(
      "/chat?from=find&event=" + event + "&via=discover&direction=" + need + "&kind=person",
    );
    expect(discoverLink(route)).toBe(
      "/discover?event=" + event + "&via=discover&direction=" + need + "&kind=person",
    );
    expect(searchPath(route)).toBe(endpoint + "/discover?direction=" + need);
    expect(searchPath(from("&direction=interest"))).toBe(endpoint + "/discover?direction=interest");
  });

  it("队伍只能携带板块、队伍及缺口序号，缺口可以是第 0 条", () => {
    const params = "&via=team&activity=" + activity + "&team=" + team + "&gap=0";
    const route = from(params);
    expect(profileLink(route)).toBe("/chat?from=find&event=" + event + params);
    expect(searchPath(route)).toBe(endpoint + "/teams/" + activity + "/" + team + "/people?gap=0");
    expect(from("&via=team")).toMatchObject({ via: "team" });
    expect(() => searchPath(from("&via=team"))).toThrow();
  });

  it.each([
    "&event=" + event,
    "&via=team&activity=" + activity,
    "&team=" + team,
    "&via=team&gap=8",
    "&via=team&gap=-1",
    "&via=team&direction=interest",
    "&direction=我的原话",
    "&direction=interest&direction=" + need,
    "&kind=foo",
    "&via=elsewhere",
  ])("有歧义的参数拒绝打开 %s", (query) => {
    expect(from(query)).toBeNull();
  });
});

const mine = {
  id: team,
  name: "纸桥组",
  remaining: 1,
  recruitment_open: true,
  gaps: ["拍摄", "剪辑"],
  members: [{ display_name: "不应复制" }],
};
function board(patch = {}, own = team, id = activity) {
  return {
    id,
    kind: "team",
    open: true,
    data: { my_team_id: own, teams: [{ ...mine, ...patch }] },
  };
}
const list = (items: unknown[]) => availableTeams({ items } as ActivityList);
describe("仅查本人仍可招募的队伍", () => {
  it("过滤满员、已撤下、未加入、无缺口、停止招募与关闭的板块", () => {
    expect(
      list([
        board({ remaining: 0 }),
        board({ hidden: true }),
        board({}, randomUUID()),
        board({ gaps: [] }),
        board({ recruitment_open: false }),
        { ...board(), open: false },
      ]),
    ).toEqual([]);
  });
  it("单队直进，多支队伍自己选，旧队伍编号失效不自动换队", () => {
    const first = list([board()]);
    expect(first).toEqual([
      { activity, team, name: "纸桥组", gaps: ["拍摄", "剪辑"], remaining: 1 },
    ]);
    const base = from("&via=team");
    expect(chooseTeam(base, first)).toEqual(first[0]);
    expect(chooseTeam(base, [...first, ...list([board({}, team, randomUUID())])])).toBeUndefined();
    expect(chooseTeam({ ...base, activity, team: randomUUID() }, first)).toBeUndefined();
    expect(chooseTeam({ ...base, activity, team, gap: 2 }, first)).toBeUndefined();
  });
});

it("可见范围来自服务，普通与论坛均可自行改变，已停用和过期方向不出现", () => {
  expect(initialNeed("recommendation_only").visibility).toBe("recommendation_only");
  expect(initialNeed("members").visibility).toBe("members");
  const usable = activeNeeds([row, { ...row, status: "expired" }, { ...row, status: "stopped" }]);
  expect(usable).toEqual([row]);
  expect(directions(usable).map((option) => option.value)).toEqual(["", "interest", need]);
});

it("新建带请求号，修改和停止带原版本，正文及可见范围只进入本场写入体", async () => {
  request.mockResolvedValue(row);
  const draft = {
    ...initialNeed("members"),
    visibility: "recommendation_only" as const,
    text: " 纸桥拍摄 ",
  };
  await saveNeed(event, draft);
  expect(request).toHaveBeenLastCalledWith(
    endpoint + "/needs",
    "POST",
    expect.objectContaining({
      request_id: draft.request_id,
      text: "纸桥拍摄",
      visibility: "recommendation_only",
    }),
    expect.any(AbortSignal),
  );
  await saveNeed(event, initialNeed("members", row));
  expect(request).toHaveBeenLastCalledWith(
    endpoint + "/needs/" + need,
    "PATCH",
    expect.objectContaining({ version: 4, visibility: "recommendation_only" }),
    expect.any(AbortSignal),
  );
  request.mockResolvedValue({ ...row, status: "stopped" });
  await stopNeed(event, row);
  expect(request).toHaveBeenLastCalledWith(
    endpoint + "/needs/" + need + "/stop",
    "POST",
    { version: 4 },
    expect.any(AbortSignal),
  );
});

it("单向只说对方能做什么，兴趣不写成互补", () => {
  expect(cardTitle("help")).toBe("能帮你什么");
  expect(cardTitle("mutual")).toBe("你们互补在哪");
  expect(cardTitle("interest")).toBe("你们的共同兴趣");
});

it("详情必须同时带活动、目标和推荐号，拒绝串人和串批次", async () => {
  const brief = {
    id: person.id,
    recommendation_id: person.recommendation_id,
    name: "林禾",
    reason: person.reason,
    tagline: "",
    tags: [],
  };
  request.mockResolvedValueOnce({ brief, facts: [] });
  expect((await detailFor(event, person)).brief).toEqual(brief);
  expect(request).toHaveBeenLastCalledWith(
    "/match/people/" +
      person.id +
      "?event_id=" +
      event +
      "&recommendation_id=" +
      person.recommendation_id,
    "GET",
    undefined,
    expect.any(AbortSignal),
  );
  for (const patch of [{ id: randomUUID() }, { recommendation_id: randomUUID() }]) {
    request.mockResolvedValueOnce({ brief: { ...brief, ...patch }, facts: [] });
    await expect(detailFor(event, person)).rejects.toThrow();
  }
});

it("反应绑定本场推荐号，不发送介绍", async () => {
  for (const reaction of ["skip", "known", "interested"] as const) {
    request.mockResolvedValueOnce({ reaction });
    await reactTo(event, person, reaction);
    expect(request).toHaveBeenLastCalledWith(
      endpoint + "/recommendations/" + person.recommendation_id + "/reaction",
      "POST",
      { reaction },
      expect.any(AbortSignal),
    );
  }
});

it("发现结果失去当期资格或出现来源不明的字段就不展示", () => {
  const home = { event_id: event, current_phase: "pair", phase_version: 3, ended: false };
  const feed = {
    event_id: event,
    phase_id: "pair",
    phase_version: 3,
    ended: false,
    paused: false,
    items: [{ kind: "person", person }],
  };
  expect(validatedFeed(home, feed).items).toHaveLength(1);
  for (const change of [
    { event_id: randomUUID() },
    { phase_version: 4 },
    { phase_id: "build" },
    { ended: true },
    { items: [{ kind: "person", person: { ...person, contact: "不可带出" } }] },
  ]) {
    expect(() => validatedFeed(home, { ...feed, ...change })).toThrow();
  }
});
it("网络重试不能把早先保存的公开版本误报为最新私密版本", async () => {
  const draft = { ...initialNeed("recommendation_only"), text: row.text };
  request.mockResolvedValueOnce({ ...row, visibility: "members" });
  await expect(saveNeed(event, draft)).rejects.toThrow("可见范围");
});
