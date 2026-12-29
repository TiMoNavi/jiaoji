import type { Display } from "../../module-view";
import type { Tasks } from "../../activity-types";

export default { brief: (item) => item.config.tasks.length + " 项任务" } satisfies Display<Tasks>;
