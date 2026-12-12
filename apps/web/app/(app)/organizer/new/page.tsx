import type { Metadata } from "next";
import { CreateEvent } from "../../../../src/modules/event/manage";

export const metadata: Metadata = { title: "创建活动 · 交集" };

export default function NewEventPage() {
  return <CreateEvent />;
}
