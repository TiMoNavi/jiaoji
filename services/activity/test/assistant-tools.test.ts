import { randomUUID } from "node:crypto";
import {
  activityContest,
  activityMine,
  activityPerson,
  activityProjects,
  toMcpToolName,
  type ActivityView,
  type ActivityKind,
  type ToolDefinition,
} from "@jiaoji/schema";
import { expect, it } from "vitest";
import { createActivityTools } from "../src/tools";

function material() {
  const userId = randomUUID(),
    entryId = randomUUID();
  const member = { user_id: userId, display_name: "纸桥选手" };
  const base = { open: true, version: 1, title: "历史作品", links: {}, id: randomUUID() };
  const item = {
    id: entryId,
    title: "栈桥方案",
    summary: "秘密摘要",
    by: "原作者",
    members: [member],
    mine: true,
    gaps: [],
    url: "",
    team_id: null,
    updated_at: new Date().toISOString(),
  };
  const project: ActivityView = {
    ...base,
    kind: "board",
    config: { closes_at: null },
    data: { entries: [item], by_team: false },
  };
  const contest = competition(project.id, entryId, item.title, item.by);
  return { userId, project, contest };
}

function competition(source: string, entryId: string, title: string, by: string): ActivityView {
  return {
    open: true,
    version: 1,
    id: randomUUID(),
    title: "纸桥评选",
    kind: "contest",
    links: { entries: source },
    config: { tracks: [], criteria: [], judges: [], audience_votes: 0, closes_at: null },
    data: {
      entries: [{ id: entryId, title, by, track: "", mine: true }],
      is_judge: false,
      my_scores: {},
      my_votes: [],
      published_at: new Date().toISOString(),
      results: [
        {
          entry_id: entryId,
          title,
          by,
          track: "",
          rank: 1,
          votes: 3,
          score: 99,
          judged_by: 1,
        },
      ],
    },
  };
}
function setup() {
  const { userId, project, contest } = material();
  const items = [contest, project];
  const eventId = randomUUID();
  const tools = createActivityTools(
    {
      hosts: async () => {
        throw Error("不应查询主办方");
      },
    },
    { matchEvent: async () => ({ event_id: eventId }) },
    { list: async () => ({ role: "organizer", participant: true, onsite: true, items }) },
    () => new Date(),
  );
  function read(contract: ToolDefinition, activitySources: ActivityKind[]) {
    const target = tools.find((tool) => tool.definition.name === toMcpToolName(contract.name))!;
    return target.run(
      { userId, conversationId: randomUUID(), turn: 1, activitySources },
      contract === activityPerson ? { id: userId } : {},
      { emitUi: async () => randomUUID() },
    );
  }
  if (project.kind !== "board" || contest.kind !== "contest") throw Error("缺少比赛示例");
  return { project, contest, read, items };
}

it("只开比赛时，不从已关闭作品中取本人记录、项目或名次，即使管理者自己提问", async () => {
  const { project, read } = setup();
  const both: ActivityKind[] = ["contest", "board"];
  expect(await read(activityPerson, both)).toMatchObject({
    results: [{ rank: 1 }],
    projects: [{ title: "栈桥方案" }],
  });
  for (const sources of [["contest"], both] as ActivityKind[][]) {
    project.open = sources.length === 1;
    for (const tool of [activityPerson, activityMine, activityProjects, activityContest]) {
      const output = await read(tool, sources);
      expect(JSON.stringify(output)).not.toMatch(/栈桥方案|秘密摘要|纸桥选手|原作者/);
      if (tool === activityPerson) expect(output).toMatchObject({ results: [], projects: [] });
      if (tool === activityContest) {
        expect(output).toMatchObject({
          contests: [{ name: "纸桥评选", results: null, open: false }],
        });
        expect(output).not.toHaveProperty("contests.0.entry_count");
      }
    }
  }
});

it("不同板块的同号作品、手录同号和链接类型错误，都不能把名次归给本人", async () => {
  const { project, contest, items, read } = setup();
  const sources: ActivityKind[] = ["board", "contest"];
  const another = structuredClone(project);
  another.id = randomUUID();
  another.data.entries[0]!.members = [{ user_id: randomUUID(), display_name: "另一位作者" }];
  items.push(another);
  contest.links.entries = another.id;
  expect(await read(activityPerson, sources)).toMatchObject({ results: [] });
  contest.links.entries = project.id;
  expect(await read(activityPerson, sources)).toMatchObject({ results: [{ rank: 1 }] });
  contest.config.source = "manual";
  contest.data.entry_count = 1;
  expect(await read(activityPerson, sources)).toMatchObject({ results: [] });
  expect(await read(activityContest, sources)).toMatchObject({
    contests: [{ entry_count: 1, results: null }],
  });
  contest.config.source = "teams";
  contest.links.teams = project.id;
  expect(await read(activityPerson, sources)).toMatchObject({ results: [] });
  const mismatched = await read(activityContest, sources);
  expect(mismatched).toMatchObject({ contests: [{ name: "纸桥评选", results: null }] });
  expect(mismatched).not.toHaveProperty("contests.0.entry_count");
});

it("列表被裁剪为空时采用已授权的总数，成员人数不公开时不报成零", async () => {
  const { contest, read } = setup();
  contest.data.entries = [];
  contest.data.entry_count = 7;
  const visible = await read(activityContest, ["contest", "board"]);
  expect(visible).toMatchObject({ contests: [{ entry_count: 7, results: [{ rank: 1 }] }] });
  contest.config.source = "members";
  expect(await read(activityContest, ["contest"])).toMatchObject({
    contests: [{ entry_count: 7, results: null }],
  });
  delete contest.data.entry_count;
  const hidden = await read(activityContest, ["contest"]);
  expect(hidden).toMatchObject({
    contests: [{ name: "纸桥评选", results: null }],
    note: expect.stringContaining("无法核对"),
  });
  expect(JSON.stringify(hidden)).not.toContain("entry_count");
});

it("比赛未到开放时间时只保留预告，不拿历史人数或名次作答", async () => {
  const { contest, read } = setup();
  contest.config.opens_at = "2100-01-01T00:00:00Z";
  contest.data.entry_count = 7;
  const sources: ActivityKind[] = ["contest", "board"];
  const preview = await read(activityContest, sources);
  expect(preview).toMatchObject({ contests: [{ name: "纸桥评选", open: false, results: null }] });
  expect(preview).not.toHaveProperty("contests.0.entry_count");
  expect(await read(activityPerson, sources)).toMatchObject({ results: [] });
});
