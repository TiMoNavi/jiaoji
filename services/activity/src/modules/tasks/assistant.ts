import { activityGames } from "@jiaoji/schema";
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
