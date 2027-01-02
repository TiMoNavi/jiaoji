import { readFile } from "node:fs/promises";

// 这三组不依赖现场板块，初始化时不能加载工作区的 TypeScript 或连接业务库。
const base = [
  "match.event_info",
  "activity.organizer",
  "match.find",
  "match.browse",
  "match.compare",
  "match.feedback",
  "match.get_person",
  "match.ask_about",
  "match.introduce",
  "ui.show_people",
  "ui.compare_people",
  "ui.show_need",
  "ui.show_shortlist",
  "ui.open_person",
  "ui.show_skills",
  "ui.ask_choice",
];

export async function readAssistantManifest(
  file = process.env.JIAOJI_ASSISTANT_TOOLS ||
    new URL("../../packages/schema/src/generated/extensions/assistant-tools.json", import.meta.url),
) {
  return JSON.parse(await readFile(file, "utf8"));
}

// 共用助手只挂原有默认权限。按场次启用的新能力由对话进程单独同步。
export function defaultTools({ blocks }) {
  const allowed = ({ audience, defaultEnabled }) =>
    audience === "member" && defaultEnabled === true;
  const declarations = blocks.flatMap(({ ai }) =>
    ai.length && allowed(ai[0]) ? ai.filter(allowed) : [],
  );
  const names = new Set(base);
  for (const { tool } of declarations) {
    if (!/^activity\.[a-z][a-z0-9_]*$/u.test(tool)) throw Error("不支持的现场工具");
    names.add(tool);
  }
  return [...names]
    .sort()
    .map((name) => name.replaceAll(".", "_") + "_mcp_jiaoji-" + name.split(".")[0]);
}

function checkRegistered(saved, tools) {
  const actual = saved?.tools;
  if (
    !saved?.id ||
    !Array.isArray(actual) ||
    actual.length !== tools.length ||
    !tools.every((name) => actual.includes(name))
  ) {
    throw Error("LibreChat 的工具清单与助手获准的清单不一致");
  }
  return saved;
}

/** 初始化和更新都在返回前核对服务回执。保留原技能、说明和活动事实助手。 */
export async function seedActivityAgents(request, agents, skillId, manifest) {
  const tools = defaultTools(manifest);
  async function save(name, instructions) {
    const existing = agents.find((item) => item.name === name);
    const saved = await request(
      existing ? "/api/agents/" + existing.id : "/api/agents",
      {
        name,
        provider: "DeepSeek 官方",
        model: "deepseek-flash",
        model_parameters: {},
        skills_enabled: true,
        skills: [skillId],
        tools,
        instructions,
      },
      existing ? "PATCH" : "POST",
    );
    return checkRegistered(saved, tools);
  }
  const peopleAgent = await save(
    "交集找人",
    "你是参与者在这场活动里的朋友，帮他认识值得认识的人，也陪他看安排、聊怎么开口。按 jiaoji-people-finder 技能进行，默认说中文，他用别的语言就跟着他。",
  );
  const factAgent = await save(
    "交集活动事实查询",
    "你负责回答当前活动的事实问题。用户问时间、日期、地点、简介、报名人数或可推荐画像数时，必须调用 match_event_info_mcp_jiaoji-match 获取事实，然后像朋友一样用中文直接回答，一两句就好。没查到就直说，不要猜。",
  );
  return { peopleAgent, factAgent };
}
