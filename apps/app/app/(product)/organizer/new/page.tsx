import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkspacePage } from "@jiaoji/web-kit/components/flow/workspace-page";
import { CreateEvent } from "@jiaoji/feature-event/manage";
import "@jiaoji/feature-event/event.css";
import "@jiaoji/feature-event/app.css";

export const metadata: Metadata = { title: "办一场活动 · 交集" };

type Props = { searchParams: Promise<{ chat?: string; mode?: string }> };

export default async function NewEventPage({ searchParams }: Props) {
  const { chat, mode } = await searchParams;
  if (chat === "1" || mode === "chat") redirect("/organizer/new/chat");
  return (
    <WorkspacePage>
      <CreateEvent />
    </WorkspacePage>
  );
}
