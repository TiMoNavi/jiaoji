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
    }
  }
});
