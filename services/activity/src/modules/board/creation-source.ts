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
    // 混合模式下，同一人可以分别编辑个人和团队作品。起草请求没有标明哪一份，只采用本人输入。
    return { group: config.allow_solo ? undefined : row.links.teams };
  },
};
