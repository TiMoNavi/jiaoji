"use client";
import { exchange } from "@jiaoji/feature-contacts/exchange";
import { InboxContent } from "@jiaoji/feature-inbox/inbox-page";

export function InboxPage({ query }: { query: Record<string, string | string[] | undefined> }) {
  return <InboxContent contacts={exchange} query={query} />;
}
