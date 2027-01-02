import { BlockIcon, IsoDateTime, type BlockDescription } from "@jiaoji/schema";

type Engine = BlockDescription["engine"];

/** 新增能力即使直接传 open=true 也要先由主办方核对设置、另行开放。 */
export function initialOpening(engine: Engine, requested?: boolean) {
  return engine === "native" && (requested ?? true);
}

/** 设置只显示经校验的图标和时段。正文和题目只在获准的板块视图里出现。 */
export function publicSettings(config: unknown) {
  if (!config || typeof config !== "object") return {};
  const values = Object.entries(config).filter(([key, value]) => {
    if (key === "icon") return BlockIcon.safeParse(value).success;
    if (key === "opens_at" || key === "closes_at")
      return value === null || IsoDateTime.safeParse(value).success;
    return false;
  });
  return Object.fromEntries(values);
}
