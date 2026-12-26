"use client";
import { exchange } from "@jiaoji/feature-contacts/exchange";
import { InboxContent } from "@jiaoji/feature-inbox/inbox-page";

export function InboxPage() {
  return <InboxContent contacts={exchange} />;
}
