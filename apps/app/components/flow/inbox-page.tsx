"use client";
import { exchange } from "@jiaoji/feature-contacts/exchange";
import { InboxContent, InboxPanelContent, type PanelProps } from "@jiaoji/feature-inbox/inbox-page";

export function InboxPage({ query }: { query: Record<string, string | string[] | undefined> }) {
  return <InboxContent contacts={exchange} query={query} />;
}

export function InboxPanel(props: PanelProps) {
  return <InboxPanelContent key={props.eventId + props.tab} contacts={exchange} {...props} />;
}
