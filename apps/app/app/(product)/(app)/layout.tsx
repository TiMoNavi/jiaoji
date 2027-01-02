import type { ReactNode } from "react";
import { WorkspacePage } from "@jiaoji/web-kit/components/flow/workspace-page";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";
import "@jiaoji/feature-activities/activity.css";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <WorkspacePage>{children}</WorkspacePage>;
}
