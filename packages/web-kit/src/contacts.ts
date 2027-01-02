import type { ComponentType } from "react";
export type RequestItem = {
  id: string;
  requesterName?: string;
  requesterHandle?: string | null;
  targetName?: string;
  targetHandle?: string | null;
  message: string | null;
  status: string;
  createdAt: string;
  avatar_url: string | null;
};
export type Contact = {
  grant_id: string;
  name: string;
  channels: { kind: string; label: string; value: string }[];
};
export type InboxData = { incoming: RequestItem[]; outgoing: RequestItem[]; contacts: Contact[] };
export type ContactDecision = "accepted" | "ignored";

export type ContactActions = {
  list: (signal?: AbortSignal) => Promise<InboxData>;
  decide: (id: string, decision: ContactDecision) => Promise<void>;
  Channels: ComponentType<{ contact: Contact }>;
};
