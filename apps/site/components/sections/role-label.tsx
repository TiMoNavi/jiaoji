import {
  BrainCircuit,
  Code2,
  Database,
  Layers,
  PanelsTopLeft,
  PenTool,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";

const symbols = new Map<string, LucideIcon>([
  ["前端开发", PanelsTopLeft],
  ["AI 工程师", BrainCircuit],
  ["产品设计", PenTool],
  ["全栈开发", Layers],
  ["创意开发", WandSparkles],
  ["后端开发", Database],
]);

export function RoleLabel({ role }: { role: string }) {
  const Icon = symbols.get(role) ?? Code2;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon className="size-[1.15em]" aria-hidden="true" />
      {role}
    </span>
  );
}
