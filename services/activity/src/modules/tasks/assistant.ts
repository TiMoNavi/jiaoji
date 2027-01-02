import { activityGames } from "@jiaoji/schema";
import type { AssistantReader } from "../../assistant-data";
import type { AssistantProjection } from "../../integration";
const HOW = {
  self: "完成后自己点“完成”",
  code: "输入现场公布的口令",
  organizer: "找主办方确认",
} as const;

export const projectTasks: AssistantProjection = (view, tool, now) => {
  if (view.kind !== "tasks" || tool !== activityGames.name) return;
  const { config, data } = view;
  if (config.closes_at && Date.parse(config.closes_at) <= now.getTime()) return;
  return {
    tasks: config.tasks.map((task) => ({
      title: task.title,
      description: task.description,
      how: HOW[task.verify],
      closes_at: config.closes_at,
      done: Boolean(data.done[task.id]),
    })),
  };
};

export default {
  read({ tool, views, fields }) {
    if (tool === activityGames.name)
      return { tasks: fields().get("tasks") ?? [], empty: "当前没有打卡任务或抽奖可参加" };
    const rows = views.filter((row) => row.kind === "tasks");
    return {
      tasks: rows.map(({ title, config, data }) => ({
        name: title,
        done: config.tasks.filter((task) => data.done[task.id]).length,
        total: config.tasks.length,
      })),
    };
  },
} satisfies AssistantReader;
