import type { Display } from "../../module-view";
import type { Board } from "../../activity-types";

export default { brief: (item) => item.data.entries.length + " 件作品" } satisfies Display<Board>;
