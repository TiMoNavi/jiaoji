import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CloudState } from "@jiaoji/web-kit/sky";
import { WorkspacePage } from "@jiaoji/web-kit/components/flow/workspace-page";
import { CreateEvent } from "@jiaoji/feature-event/manage";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";

export const metadata: Metadata = { title: "办一场活动 · 交集" };

type Props = { searchParams: Promise<{ chat?: string; mode?: string }> };

export default function NewEventPage(props: Props) {
  return (
    <Suspense fallback={<CloudState role="status">正在打开活动创建页…</CloudState>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: Props) {
  const { chat, mode } = await searchParams;
  if (chat === "1" || mode === "chat") redirect("/organizer/new/chat");
  return (
    <WorkspacePage>
      <CreateEvent />
    </WorkspacePage>
  );
}
