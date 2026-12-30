import { BoardConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { assertOpened } from "../../opening";
import type { Row, Snapshot } from "../../service/types";
import board from "./index";

export const submitProjectDraft = {
  kind: board.kind,
  action: "submit",
  read(row: Row, _snapshot: Omit<Snapshot, "rows">, now: Date) {
    const config = BoardConfig.parse(row.config);
    assertOpened({ config, now }, "项目提交");
    if (config.closes_at && Date.parse(config.closes_at) <= now.getTime())
      throw new AppError("conflict", "项目提交已经截止");
    return { group: row.links.teams };
  },
};
