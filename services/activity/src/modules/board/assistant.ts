import {
  activityMine,
  activityPerson,
  ActivityProjectsArgs,
  type ActivityView,
} from "@jiaoji/schema";
import type { AssistantReader } from "../../assistant-data";

function owned(view: ActivityView, id: string) {
  if (view.kind !== "board") return [];
  return view.data.entries.filter((entry) => entry.members.some((member) => member.user_id === id));
}

export default {
  entriesForPerson: (view, id) => owned(view, id).map((entry) => entry.id),
  read({ views, tool, input, personId, limited, people, matches }) {
    if (tool === activityPerson.name && personId) {
      const entries = views.flatMap((view) => owned(view, personId));
      return {
        projects: entries.map(({ title, summary, members, team_id, by }) => ({
          title,
          summary,
          made_by: members.length,
          team_name: team_id ? by : null,
        })),
      };
    }
    const boards = views.filter((view) => view.kind === "board");
    const entries = boards.flatMap((view) => view.data.entries);
    if (tool === activityMine.name) {
      return {
        projects: entries
          .filter((entry) => entry.mine)
          .map(({ title, summary }) => ({ title, summary })),
      };
    }
    const { text } = ActivityProjectsArgs.parse(input);
    const projects = entries
      .filter((entry) => matches(text, entry.title, entry.summary, entry.by))
      .map(({ id, title, summary, by, members, mine }) => ({
        id,
        title,
        summary,
        by,
        members: people(members),
        mine,
      }));
    const { items, note } = limited(projects, boards.length > 0, "项目看板");
    return { projects: items, note };
  },
} satisfies AssistantReader;
