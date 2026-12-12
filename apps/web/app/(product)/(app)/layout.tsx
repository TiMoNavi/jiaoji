import type { ReactNode } from "react";
import { WorkspacePage } from "@/components/flow/workspace-page";
import "@/src/modules/event/event.css";
import "@/src/modules/event/app.css";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <WorkspacePage>{children}</WorkspacePage>;
}
