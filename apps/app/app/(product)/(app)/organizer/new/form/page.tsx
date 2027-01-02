import type { Metadata } from "next";
import { CreateEvent } from "@jiaoji/feature-event/manage";

export const metadata: Metadata = { title: "办一场活动 · 交集" };

export default function NewEventPage() {
  return <CreateEvent />;
}
