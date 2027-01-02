import type { MemberHome, PublicEvent, ActivityKind, NotificationTarget } from "@jiaoji/schema";
import type { ReactNode } from "react";

export type HomeDestination =
  MemberHome["main"]["button"]["target"] | "news" | "manage" | "reports" | "intro" | "live" | "ask";

export type EntranceProps = { event: PublicEvent; eventId: string; url: string };
export type MemberPageProps = EntranceProps & {
  renderActivities: (
    kind?: ActivityKind,
    preferredId?: string,
    timeZone?: string,
    ended?: boolean,
    exitOnly?: boolean,
    peopleEnabled?: boolean,
  ) => ReactNode;
};
export type HomeProps = {
  home: MemberHome;
  open: (target: HomeDestination, itemId?: string, notice?: NotificationTarget) => void;
};
export type SlotUpdate = Pick<MemberHome, "event_id" | "slots">;
export type HomeActions = HomeProps & {
  refresh: () => void;
  reconcile?: (current: SlotUpdate) => void;
};
