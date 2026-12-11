// 动效来源：references/homepage/components/effects/role-wheel.tsx.
"use client";

import { ModelWheel, type WheelModel } from "./model-wheel";

const roles: WheelModel[] = [
  "前端开发者",
  "AI 工程师",
  "产品设计师",
  "后端开发者",
  "开源贡献者",
  "创意开发者",
  "行动派队友",
].map((name) => ({
  name,
  viewBox: "0 0 24 24",
  color: "var(--primary)",
  d: "M12 3 21 12 12 21 3 12Z",
}));

export function RoleWheel({
  models = roles,
  label = "伙伴方向示例",
}: {
  models?: WheelModel[];
  label?: string;
}) {
  return <ModelWheel models={models} hold={2100} className="people-role-wheel" label={label} />;
}
