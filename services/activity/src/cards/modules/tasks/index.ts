import type {
  ActivityHomeModule,
  ActivityHomeAction,
  ActivityView,
  ActivityTaskCard,
} from "@jiaoji/schema";
import type { TaskState } from "../../../modules/tasks";
import type { Row } from "../../../service/types";
import { confirmed } from "../../../attendance/ledger";
import type { CardInput, CardSnapshot } from "../../snapshot";
import { publicText, endedAt, sourceVersion } from "../../source";
import { base, availability } from "../../progress";
import { isUpcoming } from "../../../opening";

function forAdmission(row: Row, userId: string, admission: string | undefined) {
  const state = row.state as TaskState;
  const own = Object.entries(state.done[userId] ?? {}).filter(
    ([, entry]) => typeof entry !== "string" && confirmed(entry, admission),
  );
  return { ...row, state: { ...state, done: { [userId]: Object.fromEntries(own) } } };
}

const taskAction = { self: "complete", code: "enter_code", organizer: "ask_staff" } as const;

export function taskCards(input: CardInput): ActivityTaskCard[] {
  const { snapshot, view } = input;
  if (
    view.kind !== "tasks" ||
    isUpcoming(view.config, snapshot.now) ||
    !snapshot.actor.participant ||
    endedAt(view.config.closes_at, snapshot)
  )
    return [];
  return view.config.tasks
    .filter((task) => !view.data.done[task.id])
    .map((task) => {
      const fields = {
        kind: "task" as const,
        activity_id: view.id,
        target_id: task.id,
        title: publicText(task.title),
        description: publicText(task.description),
        verify: task.verify,
      };
      return {
        ...fields,
        actions: [taskAction[task.verify]],
        source_version: sourceVersion(input, fields),
      };
    });
}

export function progressOf(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  if (view.kind !== "tasks") throw new Error("入口与板块类型不一致");
  const { tasks, closes_at } = view.config;
  const missing = tasks.filter((task) => !view.data.done[task.id]);
  const { status, allowed, opens_at } = availability(view, snapshot, {
    completed: tasks.length > 0 && !missing.length,
    readonly: !snapshot.actor.participant,
    blocked: !tasks.length,
  });
  const actions = new Set<ActivityHomeAction>(["view"]);
  if (allowed) for (const task of missing) actions.add(taskAction[task.verify]);
  return {
    ...base(view, status, [...actions]),
    kind: view.kind,
    opens_at,
    done: tasks.length - missing.length,
    total: tasks.length,
    closes_at,
  };
}

export default { progress: progressOf, forAdmission };
