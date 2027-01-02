import type { Metadata } from "next";
import { HostChat } from "@/components/flow/host-chat";

export const metadata: Metadata = { title: "办活动的对话 · 交集" };

export default function NewEventChatPage() {
  return <HostChat />;
}
