"use client";

import { FrostCloud } from "@/components/illustrations/frost-cloud";

/** 首页的磨砂小云朵（来自 AffectUI Frost Cloud），换成首页的紫色。 */
export function Cloud({ className = "" }: { className?: string }) {
  return (
    <div className={`tp-cloud ${className}`}>
      <FrostCloud background={false} label="交集的 AI 助手，一朵会眨眼的小云" />
    </div>
  );
}
