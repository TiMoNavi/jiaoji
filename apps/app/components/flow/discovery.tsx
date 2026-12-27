"use client";
import { DiscoverPage } from "@jiaoji/feature-discovery/discover";
import { InboxPanel } from "./inbox-page";

export function Discovery() {
  return <DiscoverPage renderInbox={(props) => <InboxPanel {...props} />} />;
}
