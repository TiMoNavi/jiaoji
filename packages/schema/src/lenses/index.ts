/**
 * 内置的 4 份镜头起始配置。内容由任务 22 打磨；改动时同步告知 00（CHANGELOG）和 21。
 */
import type { LensKind } from "../common";
import { LensConfig } from "../lens";
import academic from "./academic.json" with { type: "json" };
import casual from "./casual.json" with { type: "json" };
import hackathon from "./hackathon.json" with { type: "json" };
import pro from "./pro.json" with { type: "json" };

export const BUILTIN_LENSES: Record<LensKind, LensConfig> = {
  pro: LensConfig.parse(pro),
  hackathon: LensConfig.parse(hackathon),
  academic: LensConfig.parse(academic),
  casual: LensConfig.parse(casual),
};
