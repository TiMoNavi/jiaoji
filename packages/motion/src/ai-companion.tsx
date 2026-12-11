"use client";

// 来源：references/homepage/components/ai-companion.tsx。
import { FrostCloud } from "./illustrations/frost-cloud";
import { useMotionPreference } from "./motion-preference";
import { cn } from "./utils";

export const aiCompanionLabels = {
  idle: "等你开口",
  thinking: "正在思考",
  reading: "正在读取材料",
  done: "已完成",
} as const;

export type AiCompanionState = keyof typeof aiCompanionLabels;

export function AiCompanion({
  className,
  state = "idle",
  showStatus = false,
}: {
  className?: string;
  state?: AiCompanionState;
  showStatus?: boolean;
}) {
  const { paused } = useMotionPreference();
  return (
    <div className={cn("ai-companion", className)} data-state={state}>
      <FrostCloud
        background={false}
        paused={paused}
        followPointer={state === "idle"}
        label={showStatus ? "交集助手" : `交集助手，${aiCompanionLabels[state]}`}
      />
      {showStatus && (
        <p role="status" className="ai-companion-status">
          {aiCompanionLabels[state]}
        </p>
      )}
    </div>
  );
}
